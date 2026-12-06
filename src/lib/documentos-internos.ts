import { supabase } from "@/integrations/supabase/client";
import { PETICOES_MAX_BYTES } from "@/lib/peticoes.functions";
import {
  lerTranscriptDiscord,
  pareceTranscriptDiscord,
  type TranscricaoTicket,
} from "@/lib/transcript-discord";

/**
 * Documentos juntados pela equipe (PDF ou transcript de ticket do Discord):
 * leitura no navegador e envio. Usado no quadro "Documentos juntados pela
 * Corregedoria" e no "Lançar ato" da certidão.
 */

export interface DocumentoLido {
  file: File;
  tipo: "pdf" | "transcript";
  /** Nome exibido: "#canal" no transcript, o nome do arquivo no PDF. */
  nome: string;
  paginas: number | null;
  transcricao: TranscricaoTicket | null;
}

/** Confere e lê o arquivo (lança erro com mensagem amigável se não servir). */
export async function lerArquivoDocumento(file: File): Promise<DocumentoLido> {
  const html = /\.html?$/i.test(file.name) || file.type === "text/html";
  const pdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
  if (!html && !pdf) throw new Error("Envie um PDF ou o transcript do ticket (.html).");
  if (file.size > PETICOES_MAX_BYTES) throw new Error("O arquivo pode ter no máximo 10 MB.");
  if (html) {
    const texto = await file.text();
    if (!pareceTranscriptDiscord(texto)) {
      throw new Error("Este .html não parece um transcript de ticket do Discord.");
    }
    const transcricao = lerTranscriptDiscord(texto);
    if (!transcricao.mensagens.length) throw new Error("O transcript não tem mensagens.");
    return {
      file,
      tipo: "transcript",
      nome: transcricao.canal ? `#${transcricao.canal}` : file.name,
      paginas: null,
      transcricao,
    };
  }
  const bytes = await file.arrayBuffer();
  const cab = new TextDecoder("latin1").decode(new Uint8Array(bytes.slice(0, 1024)));
  if (!cab.includes("%PDF-")) throw new Error(`"${file.name}" não é um PDF válido.`);
  let paginas: number | null = null;
  try {
    const { PDFDocument } = await import("pdf-lib");
    paginas = (
      await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
    ).getPageCount();
  } catch {
    paginas = null;
  }
  return { file, tipo: "pdf", nome: file.name, paginas, transcricao: null };
}

type Preparar = (a: {
  data: { denuncia_id: string; tipo: "pdf" | "transcript"; tamanho: number };
}) => Promise<{ path: string; token: string; bucket: string }>;
type Juntar = (a: {
  data: {
    denuncia_id: string;
    path: string;
    nome: string;
    tipo: "pdf" | "transcript";
    paginas: number | null;
    transcricao: TranscricaoTicket | null;
    movimento_id?: string | null;
  };
}) => Promise<{ id: string }>;

/** Envia o arquivo ao espaço privado (antes de lançar o ato). */
export async function enviarArquivoDocumento(
  doc: DocumentoLido,
  denunciaId: string,
  preparar: Preparar,
): Promise<string> {
  const r = await preparar({
    data: { denuncia_id: denunciaId, tipo: doc.tipo, tamanho: doc.file.size },
  });
  const { error } = await supabase.storage
    .from(r.bucket)
    .uploadToSignedUrl(r.path, r.token, doc.file, {
      contentType: doc.tipo === "transcript" ? "text/html" : "application/pdf",
    });
  if (error) throw new Error(error.message);
  return r.path;
}

/** Registra a juntada do arquivo já enviado (com evento próprio ou anexa a uma certidão). */
export async function registrarDocumento(
  doc: DocumentoLido,
  denunciaId: string,
  path: string,
  juntar: Juntar,
  movimentoId?: string | null,
): Promise<void> {
  await juntar({
    data: {
      denuncia_id: denunciaId,
      path,
      nome: doc.nome,
      tipo: doc.tipo,
      paginas: doc.paginas,
      transcricao: doc.transcricao,
      movimento_id: movimentoId ?? null,
    },
  });
}

export function resumoDocumento(doc: DocumentoLido): string {
  if (doc.transcricao) {
    const n = doc.transcricao.mensagens.filter((m) => !m.sistema).length;
    return `Discord · ${n} mensage${n === 1 ? "m" : "ns"}`;
  }
  const kb =
    doc.file.size >= 1024 * 1024
      ? `${(doc.file.size / 1024 / 1024).toFixed(1).replace(".", ",")} MB`
      : `${Math.max(1, Math.round(doc.file.size / 1024))} KB`;
  return `${doc.paginas ? `${doc.paginas} pág${doc.paginas > 1 ? "s" : ""} · ` : ""}${kb}`;
}
