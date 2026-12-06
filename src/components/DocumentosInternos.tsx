import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  MessagesSquare,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { isAdminRole } from "@/lib/access-roles";
import {
  PETICOES_MAX_BYTES,
  abrirPeticao,
  juntarDocumentoInterno,
  prepararDocumentoInterno,
  removerDocumentoInterno,
  type Peticao,
} from "@/lib/peticoes.functions";
import {
  lerTranscriptDiscord,
  pareceTranscriptDiscord,
  type TranscricaoTicket,
} from "@/lib/transcript-discord";
import { usePeticoes } from "@/components/PeticoesDenuncia";
import { tamanhoLegivel } from "@/components/PeticoesUploader";

function dataHora(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function iniciais(nome: string): string {
  const p = nome
    .replace(/[^A-Za-zÀ-ÿ ]/g, " ")
    .trim()
    .split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p[1]?.[0] ?? "")).toUpperCase() || "?";
}

function resumoTranscricao(t: TranscricaoTicket): string {
  const msgs = t.mensagens.filter((m) => !m.sistema);
  const datas = msgs.map((m) => m.data).filter((d): d is string => !!d);
  const periodo =
    datas.length > 1
      ? ` (${dataHora(datas[0])} → ${dataHora(datas[datas.length - 1])})`
      : datas.length
        ? ` (${dataHora(datas[0])})`
        : "";
  return `Discord · ${msgs.length} mensage${msgs.length === 1 ? "m" : "ns"}${periodo}`;
}

/**
 * Documentos juntados pela equipe (só usuários internos): PDFs e transcripts
 * de tickets do Discord. Cada juntada vira um evento na linha do tempo; só a
 * cúpula remove. Ficam guardados sem prazo.
 */
export function DocumentosInternos({
  denunciaId,
  cargo,
}: {
  denunciaId: string;
  cargo: string | null;
}) {
  const qc = useQueryClient();
  const q = usePeticoes(denunciaId);
  const preparar = useServerFn(prepararDocumentoInterno);
  const juntar = useServerFn(juntarDocumentoInterno);
  const abrir = useServerFn(abrirPeticao);
  const inputRef = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [vendo, setVendo] = useState<Peticao | null>(null);
  const [removendo, setRemovendo] = useState<Peticao | null>(null);
  const [carregando, setCarregando] = useState<string | null>(null);
  const cupula = isAdminRole(cargo);
  const lista = (q.data ?? []).filter((p) => p.origem === "interno");

  async function enviar(file: File) {
    const html = /\.html?$/i.test(file.name) || file.type === "text/html";
    const pdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
    if (!html && !pdf) {
      toast.error("Envie um PDF ou o transcript do ticket (.html).");
      return;
    }
    if (file.size > PETICOES_MAX_BYTES) {
      toast.error("O arquivo pode ter no máximo 10 MB.");
      return;
    }
    setEnviando(file.name);
    try {
      let transcricao: TranscricaoTicket | null = null;
      let paginas: number | null = null;
      if (html) {
        const texto = await file.text();
        if (!pareceTranscriptDiscord(texto)) {
          throw new Error("Este .html não parece um transcript de ticket do Discord.");
        }
        transcricao = lerTranscriptDiscord(texto);
        if (!transcricao.mensagens.length) throw new Error("O transcript não tem mensagens.");
      } else {
        const bytes = await file.arrayBuffer();
        const cab = new TextDecoder("latin1").decode(new Uint8Array(bytes.slice(0, 1024)));
        if (!cab.includes("%PDF-")) throw new Error(`"${file.name}" não é um PDF válido.`);
        try {
          const { PDFDocument } = await import("pdf-lib");
          paginas = (
            await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
          ).getPageCount();
        } catch {
          paginas = null;
        }
      }
      const tipo = html ? "transcript" : "pdf";
      const r = await preparar({ data: { denuncia_id: denunciaId, tipo, tamanho: file.size } });
      const { error } = await supabase.storage
        .from(r.bucket)
        .uploadToSignedUrl(r.path, r.token, file, {
          contentType: html ? "text/html" : "application/pdf",
        });
      if (error) throw new Error(error.message);
      const nome = transcricao?.canal ? `#${transcricao.canal}` : file.name;
      await juntar({
        data: { denuncia_id: denunciaId, path: r.path, nome, tipo, paginas, transcricao },
      });
      toast.success(html ? "Transcript juntado aos autos." : "Documento juntado aos autos.");
      qc.invalidateQueries({ queryKey: ["peticoes", denunciaId] });
      qc.invalidateQueries({ queryKey: ["denuncia", denunciaId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao juntar o documento.");
    } finally {
      setEnviando(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function acessar(p: Peticao, baixar: boolean) {
    const aba = baixar ? null : window.open("about:blank", "_blank");
    setCarregando(`${p.id}-${baixar ? "b" : "a"}`);
    try {
      const r = await abrir({ data: { id: p.id, baixar } });
      if (aba) aba.location.href = r.url;
      else window.location.href = r.url;
    } catch (e) {
      aba?.close();
      toast.error(e instanceof Error ? e.message : "Não foi possível abrir o documento.");
    } finally {
      setCarregando(null);
    }
  }

  return (
    <div className="surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-lg">Documentos juntados pela Corregedoria</h3>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
          só equipe interna
        </span>
      </div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f && !enviando) void enviar(f);
        }}
        className={`mt-3 flex flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed px-4 py-4 text-center text-xs transition-colors ${
          dragOver ? "border-primary bg-primary/5" : "border-border bg-surface-2/40"
        }`}
      >
        {enviando ? (
          <span className="inline-flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Juntando {enviando}…
          </span>
        ) : (
          <>
            <div className="text-muted-foreground">
              Arraste aqui um <strong>PDF</strong> ou o{" "}
              <strong>transcript do ticket (.html)</strong>, ou{" "}
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="text-primary underline decoration-dotted underline-offset-2 hover:decoration-solid"
              >
                selecione do computador
              </button>
            </div>
            <div className="text-[11px] text-muted-foreground">
              Até 10 MB · cada juntada vira um evento na linha do tempo
            </div>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf,text/html,.html,.htm"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void enviar(f);
          }}
        />
      </div>

      {lista.length > 0 && (
        <ul className="mt-3 space-y-2">
          {lista.map((p) => {
            const ticket = p.tipo === "transcript";
            return (
              <li
                key={p.id}
                className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border px-3 py-2 text-sm ${
                  p.removido_em ? "opacity-60" : ""
                }`}
              >
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    ticket ? "bg-indigo-800/80 text-indigo-100" : "bg-red-900/70 text-red-100"
                  }`}
                >
                  {ticket ? "TICKET" : "PDF"}
                </span>
                <span className="min-w-0 flex-1 truncate" title={p.nome}>
                  {p.nome}
                </span>
                {!p.removido_em && (
                  <span className="flex gap-1.5">
                    {ticket ? (
                      <button
                        type="button"
                        onClick={() => setVendo(p)}
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2"
                      >
                        <Eye className="h-3.5 w-3.5" /> Ver conversa
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => acessar(p, false)}
                        disabled={!!carregando}
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2"
                      >
                        {carregando === `${p.id}-a` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ExternalLink className="h-3.5 w-3.5" />
                        )}
                        Abrir
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => acessar(p, true)}
                      disabled={!!carregando}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2"
                    >
                      {carregando === `${p.id}-b` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {ticket ? "Original" : "Baixar"}
                    </button>
                    {cupula && (
                      <button
                        type="button"
                        title="Remover dos autos"
                        aria-label={`Remover ${p.nome}`}
                        onClick={() => setRemovendo(p)}
                        className="rounded-md border border-border p-1 text-muted-foreground hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                )}
                <span className="w-full text-xs text-muted-foreground">
                  {ticket && p.transcricao
                    ? resumoTranscricao(p.transcricao)
                    : `${p.paginas ? `${p.paginas} pág${p.paginas > 1 ? "s" : ""} · ` : ""}${tamanhoLegivel(p.tamanho)}`}
                  {" · "}juntado{p.enviado_por_nome ? ` por ${p.enviado_por_nome}` : ""} em{" "}
                  {dataHora(p.enviado_em)}
                  {p.removido_em &&
                    ` · removido em ${dataHora(p.removido_em)}${p.removido_por_nome ? ` por ${p.removido_por_nome}` : ""}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {vendo?.transcricao && (
        <ConversaTicket t={vendo.transcricao} onClose={() => setVendo(null)} />
      )}
      {removendo && (
        <RemoverDocumento
          doc={removendo}
          denunciaId={denunciaId}
          onClose={() => setRemovendo(null)}
        />
      )}
    </div>
  );
}

/** Conversa do ticket, no formato de chat. */
function ConversaTicket({ t, onClose }: { t: TranscricaoTicket; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle className="flex items-center gap-2 text-base">
            <MessagesSquare className="h-4 w-4 text-primary" /> #{t.canal ?? "ticket"}
          </DialogTitle>
          <DialogDescription>{t.servidor ?? "Discord"}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto px-5 py-4">
          {t.mensagens.map((m, i) =>
            m.sistema ? (
              <div key={i} className="text-center text-[11px] italic text-muted-foreground">
                {m.texto}
              </div>
            ) : (
              <div key={i} className="flex gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[11px] font-semibold">
                  {iniciais(m.autor)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-semibold">{m.autor}</span>
                    {m.cargo && <span className="text-[11px] text-primary">{m.cargo}</span>}
                    {m.bot && (
                      <span className="rounded bg-indigo-700 px-1 text-[9px] font-bold text-white">
                        BOT
                      </span>
                    )}
                    <span className="text-[11px] text-muted-foreground">{dataHora(m.data)}</span>
                  </div>
                  {m.resposta && (
                    <div className="my-0.5 border-l-2 border-border pl-2 text-[11.5px] italic text-muted-foreground">
                      em resposta a {m.resposta.autor}: “{m.resposta.trecho}”
                    </div>
                  )}
                  {m.texto && (
                    <div className="whitespace-pre-wrap break-words text-sm">{m.texto}</div>
                  )}
                  {m.embeds.map((e, k) => (
                    <div
                      key={k}
                      className="mt-1 rounded border-l-4 border-border bg-surface-2/60 px-3 py-2 text-xs"
                    >
                      {e.titulo && <div className="font-semibold">{e.titulo}</div>}
                      {e.descricao && (
                        <div className="whitespace-pre-wrap text-muted-foreground">
                          {e.descricao}
                        </div>
                      )}
                      {e.campos.map((c, j) => (
                        <div key={j}>
                          <span className="font-semibold">{c.nome}:</span> {c.valor}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ),
          )}
        </div>
        <div className="flex items-center gap-1.5 border-t border-border px-5 py-2 text-[11px] text-muted-foreground">
          <FileText className="h-3.5 w-3.5" /> Lido do arquivo original exportado do Discord; emojis
          e botões omitidos.
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RemoverDocumento({
  doc,
  denunciaId,
  onClose,
}: {
  doc: Peticao;
  denunciaId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const remover = useServerFn(removerDocumentoInterno);
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  async function confirmar() {
    setSalvando(true);
    try {
      await remover({ data: { id: doc.id, motivo: motivo.trim() } });
      toast.success("Documento removido dos autos.");
      qc.invalidateQueries({ queryKey: ["peticoes", denunciaId] });
      qc.invalidateQueries({ queryKey: ["denuncia", denunciaId] });
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível remover.");
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remover documento dos autos</DialogTitle>
          <DialogDescription>
            “{doc.nome}” deixa de constar dos autos e o arquivo é apagado. O evento da juntada fica
            cancelado na linha do tempo, com o motivo.
          </DialogDescription>
        </DialogHeader>
        <label className="grid gap-1.5">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">
            Motivo (obrigatório)
          </span>
          <textarea
            rows={3}
            autoFocus
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ex.: arquivo juntado no processo errado"
            className="rounded-md border border-border bg-transparent px-3 py-2 text-sm outline-none focus:border-primary"
          />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            onClick={confirmar}
            disabled={motivo.trim().length < 5 || salvando}
          >
            {salvando ? "Removendo..." : "Remover"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
