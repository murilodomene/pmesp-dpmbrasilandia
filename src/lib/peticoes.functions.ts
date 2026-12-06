/* eslint-disable @typescript-eslint/no-explicit-any -- tabela e espaço novos: o cliente tipado pode ainda não conhecê-los */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isInternalRole } from "@/lib/access-roles";
import type { TranscricaoTicket } from "@/lib/transcript-discord";

/**
 * Petições em PDF enviadas pelo denunciante (petições de advogado,
 * procurações, laudos…). Ficam no espaço privado "denuncia-pdfs" por 30 dias;
 * depois o arquivo é expurgado e só o registro (nome, data, páginas) fica no
 * processo. Os arquivos são gravados, abertos e apagados só pelo servidor
 * (chave de serviço); quem vê o registro é quem já vê o processo.
 */

export const BUCKET_PETICOES = "denuncia-pdfs";
export const PETICOES_MAX_ARQUIVOS = 5;
export const PETICOES_MAX_BYTES = 10 * 1024 * 1024;
export const PETICOES_DIAS = 30;

export interface Peticao {
  id: string;
  denuncia_id: string;
  nome: string;
  path: string;
  tamanho: number;
  paginas: number | null;
  enviado_em: string;
  /** Nulo nos documentos juntados pela equipe (guardados sem prazo). */
  expira_em: string | null;
  removido_em: string | null;
  removido_por_nome: string | null;
  /** "interno": juntado pela equipe (PDF ou transcript de ticket). */
  origem?: "denunciante" | "interno";
  tipo?: "pdf" | "transcript";
  enviado_por_nome?: string | null;
  movimento_id?: string | null;
  transcricao?: TranscricaoTicket | null;
}

/** PDF já enviado ao espaço temporário, aguardando o envio da denúncia. */
export const peticaoEnviadaSchema = z.object({
  path: z.string().regex(/^entrada\/[0-9a-f-]{36}\.pdf$/i, "Arquivo enviado inválido."),
  nome: z.string().trim().min(1).max(200),
  paginas: z.number().int().min(0).max(5000).optional().nullable(),
});
export type PeticaoEnviada = z.infer<typeof peticaoEnviadaSchema>;

export function naoInstalado(error: { message?: string; code?: string } | null): boolean {
  const msg = error?.message ?? "";
  return (
    error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    error?.code === "PGRST202" ||
    /bucket not found/i.test(msg) ||
    (/denuncia_peticoes|peticoes_pode_limpar|documento_interno|documento_pode_juntar|origem/i.test(
      msg,
    ) &&
      /does not exist|could not find|schema cache/i.test(msg))
  );
}

export function erroPeticoes(error: { message?: string; code?: string } | null): Error {
  if (naoInstalado(error)) {
    return new Error(
      "Esta função de documentos ainda não foi instalada no banco deste site (falta rodar o script SQL).",
    );
  }
  return new Error(error?.message ?? "Falha ao processar o PDF.");
}

/* ------------ envio (canal público, com ou sem login) ------------ */

/**
 * Reserva um endereço temporário e devolve um token de envio de uso único:
 * o navegador manda o PDF direto ao espaço privado, sem passar pelo site.
 */
export const prepararEnvioPeticao = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        nome: z.string().trim().min(1).max(200),
        tamanho: z
          .number()
          .int()
          .min(1, "Arquivo vazio.")
          .max(PETICOES_MAX_BYTES, "Cada PDF pode ter no máximo 10 MB."),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    if (!/\.pdf$/i.test(data.nome)) throw new Error("Envie apenas arquivos em PDF.");
    const sb = await (await import("@/lib/peticoes.server")).admin();
    const path = `entrada/${crypto.randomUUID()}.pdf`;
    const { data: r, error } = await sb.storage.from(BUCKET_PETICOES).createSignedUploadUrl(path);
    if (error || !r) throw erroPeticoes(error);
    return { path, token: r.token as string, bucket: BUCKET_PETICOES };
  });

/* ------------ consulta (equipe) ------------ */

export const listPeticoes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ denuncia_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await (context.supabase as any)
      .from("denuncia_peticoes")
      .select("*")
      .eq("denuncia_id", data.denuncia_id)
      .order("enviado_em", { ascending: true });
    if (error) {
      if (naoInstalado(error)) return [] as Peticao[];
      throw erroPeticoes(error);
    }
    return (rows ?? []) as Peticao[];
  });

/** Endereço temporário (1 h) para abrir ou baixar a petição. */
export const abrirPeticao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), baixar: z.boolean().optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    // A leitura com o usuário confere se ele pode ver o processo.
    const { data: p, error } = await (context.supabase as any)
      .from("denuncia_peticoes")
      .select("id, nome, path, removido_em")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw erroPeticoes(error);
    if (!p) throw new Error("Petição não encontrada.");
    if (p.removido_em) throw new Error("Este PDF já foi expurgado do sistema (prazo de 30 dias).");
    const sb = await (await import("@/lib/peticoes.server")).admin();
    // Transcript (.html) nunca é aberto no navegador a partir do armazenamento: só baixado.
    const baixar = data.baixar || /\.html?$/i.test(p.path);
    const { data: signed, error: e2 } = await sb.storage
      .from(BUCKET_PETICOES)
      .createSignedUrl(p.path, 60 * 60, baixar ? { download: p.nome } : undefined);
    if (e2 || !signed) throw new Error(e2?.message ?? "Não foi possível abrir o PDF.");
    return { url: signed.signedUrl as string, nome: p.nome as string };
  });

/* ------------ expurgo ------------ */

async function cargoDoUsuario(context: { supabase: any; userId: string }): Promise<string | null> {
  const { data } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .maybeSingle();
  return (data?.role as string | undefined) ?? null;
}

async function exigirCupula(context: { supabase: any }): Promise<void> {
  const { data, error } = await context.supabase.rpc("peticoes_pode_limpar");
  if (error) throw erroPeticoes(error);
  if (!data) {
    throw new Error(
      "Só o Corregedor-Geral, o Subcorregedor-Geral e o Corregedor Supervisor podem limpar os PDFs.",
    );
  }
}

/**
 * Faxina automática: roda quando a equipe abre a Corregedoria e só apaga o
 * que já venceu. Silenciosa (nunca derruba a tela).
 */
export const faxinaPeticoes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      if (!isInternalRole(await cargoDoUsuario(context as any))) return { removidos: 0 };
      const { expurgar } = await import("@/lib/peticoes.server");
      const r = await expurgar(false, null);
      return { removidos: r.removidos };
    } catch (e) {
      if (!naoInstalado(e as { message?: string })) console.error("[peticoes] faxina", e);
      return { removidos: 0 };
    }
  });

export const resumoPeticoes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirCupula(context as any);
    const srv = await import("@/lib/peticoes.server");
    const sb = await srv.admin();
    const { data, error } = await sb
      .from("denuncia_peticoes")
      .select("tamanho, expira_em")
      .eq("origem", "denunciante")
      .is("removido_em", null)
      .limit(10000);
    if (error) throw erroPeticoes(error);
    const agora = Date.now();
    const lista = (data ?? []) as Array<{ tamanho: number; expira_em: string | null }>;
    const vencidas = lista.filter((p) => p.expira_em && new Date(p.expira_em).getTime() <= agora);
    const limite = agora - 24 * 60 * 60 * 1000;
    const entrada = await srv.arquivosNaPasta(sb, "entrada");
    return {
      armazenados: lista.length,
      bytes: lista.reduce((s, p) => s + (p.tamanho ?? 0), 0),
      vencidos: vencidas.length,
      bytesVencidos: vencidas.reduce((s, p) => s + (p.tamanho ?? 0), 0),
      abandonados: entrada.filter((a) => (a.criado ? new Date(a.criado).getTime() < limite : false))
        .length,
    };
  });

export const limparPeticoes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        modo: z.enum(["vencidas", "todas"]),
        confirmacao: z.string().trim().max(40).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await exigirCupula(context as any);
    if (data.modo === "todas" && (data.confirmacao ?? "").toUpperCase() !== "PETICOES") {
      throw new Error("Digite exatamente PETICOES para confirmar.");
    }
    const { data: perfil } = await (context.supabase as any)
      .from("profiles")
      .select("nome")
      .eq("id", context.userId)
      .maybeSingle();
    const { expurgar } = await import("@/lib/peticoes.server");
    return expurgar(data.modo === "todas", (perfil?.nome as string | undefined) ?? "Cúpula");
  });

/* ------------ documentos juntados pela equipe ------------ */

const tipoDocumento = z.enum(["pdf", "transcript"]);

/** Endereço de envio de uso único para um PDF ou transcript da equipe. */
export const prepararDocumentoInterno = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        denuncia_id: z.string().uuid(),
        tipo: tipoDocumento,
        tamanho: z
          .number()
          .int()
          .min(1, "Arquivo vazio.")
          .max(PETICOES_MAX_BYTES, "O arquivo pode ter no máximo 10 MB."),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: pode, error } = await (context.supabase as any).rpc("documento_pode_juntar");
    if (error) throw erroPeticoes(error);
    if (!pode) throw new Error("Só a equipe interna pode juntar documentos.");
    const sb = await (await import("@/lib/peticoes.server")).admin();
    const ext = data.tipo === "pdf" ? "pdf" : "html";
    const path = `${data.denuncia_id}/interno/${crypto.randomUUID()}.${ext}`;
    const { data: r, error: e2 } = await sb.storage
      .from(BUCKET_PETICOES)
      .createSignedUploadUrl(path);
    if (e2 || !r) throw erroPeticoes(e2);
    return { path, token: r.token as string, bucket: BUCKET_PETICOES };
  });

const transcricaoSchema = z.object({
  servidor: z.string().max(300).nullable(),
  canal: z.string().max(300).nullable(),
  mensagens: z
    .array(
      z.object({
        autor: z.string().max(300),
        cargo: z.string().max(300).nullable(),
        bot: z.boolean(),
        data: z.string().max(60).nullable(),
        texto: z.string().max(20000),
        resposta: z.object({ autor: z.string().max(300), trecho: z.string().max(400) }).nullable(),
        embeds: z
          .array(
            z.object({
              titulo: z.string().max(1000).nullable(),
              descricao: z.string().max(10000).nullable(),
              campos: z
                .array(z.object({ nome: z.string().max(500), valor: z.string().max(2000) }))
                .max(50),
            }),
          )
          .max(20),
        sistema: z.boolean(),
      }),
    )
    .min(1, "O transcript não tem mensagens.")
    .max(5000),
});

/** Registra o documento enviado: confere o arquivo e lança o evento de juntada. */
export const juntarDocumentoInterno = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        denuncia_id: z.string().uuid(),
        path: z.string().max(300),
        nome: z.string().trim().min(1).max(200),
        tipo: tipoDocumento,
        paginas: z.number().int().min(0).max(5000).optional().nullable(),
        transcricao: transcricaoSchema.optional().nullable(),
        /** Certidão recém-lançada à qual o documento fica anexo (sem evento próprio). */
        movimento_id: z.string().uuid().optional().nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const ext = data.tipo === "pdf" ? "pdf" : "html";
    const prefixo = `${data.denuncia_id}/interno/`;
    if (
      !data.path.startsWith(prefixo) ||
      !new RegExp(`^[0-9a-f-]{36}\\.${ext}$`, "i").test(data.path.slice(prefixo.length))
    ) {
      throw new Error("Arquivo inválido.");
    }
    if (data.tipo === "transcript" && !data.transcricao) {
      throw new Error("Não foi possível ler o transcript.");
    }
    const srv = await import("@/lib/peticoes.server");
    const tamanho = await srv.conferirDocumentoInterno(data.path, data.tipo);
    const t = data.transcricao;
    const n = t ? t.mensagens.filter((m) => !m.sistema).length : 0;
    const descricao =
      data.tipo === "transcript" && t
        ? `Juntado aos autos o transcript do ticket "#${t.canal ?? data.nome}" (Discord), com ${n} mensage${n === 1 ? "m" : "ns"}.`
        : `Juntado aos autos o documento "${data.nome}"${data.paginas ? `, com ${data.paginas} página${data.paginas === 1 ? "" : "s"}` : ""}.`;
    const { data: id, error } = await (context.supabase as any).rpc("juntar_documento_interno", {
      _denuncia_id: data.denuncia_id,
      _path: data.path,
      _nome: data.nome,
      _tipo: data.tipo,
      _tamanho: tamanho,
      _paginas: data.paginas ?? null,
      _transcricao: data.tipo === "transcript" ? t : null,
      _descricao: descricao,
      ...(data.movimento_id ? { _movimento_id: data.movimento_id } : {}),
    });
    if (error) {
      await srv.apagarArquivo(data.path).catch(() => undefined);
      throw erroPeticoes(error);
    }
    return { id: id as string };
  });

/** Remove um documento juntado pela equipe (só a cúpula; motivo obrigatório). */
export const removerDocumentoInterno = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        motivo: z.string().trim().min(5, "Informe o motivo da remoção.").max(1000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: path, error } = await (context.supabase as any).rpc("remover_documento_interno", {
      _id: data.id,
      _motivo: data.motivo,
    });
    if (error) throw erroPeticoes(error);
    if (path) {
      const srv = await import("@/lib/peticoes.server");
      await srv.apagarArquivo(String(path)).catch((e) => console.error("[documentos] arquivo", e));
    }
    return { ok: true };
  });
