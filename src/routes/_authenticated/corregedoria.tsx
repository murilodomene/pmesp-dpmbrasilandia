import { montarNotaCulpa } from "@/lib/nota-culpa";
import { montarAutoInterrogatorio, montarTermoDeclaracoes } from "@/lib/termos-apfd";
import { ROLE_LABELS as ROTULOS_CARGO, isInternalRole } from "@/lib/access-roles";
import { NumeroProcedimento } from "@/components/NumeroProcedimento";
import { InstaurarProcedimentoBotao, CARGOS_INSTAURACAO } from "@/components/InstaurarProcedimentoDialog";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState, useEffect, useRef } from "react";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Header } from "@/components/Header";
import { StatusBadge, STATUS_LABEL } from "@/components/StatusBadge";
import { RelogioPrescricao } from "@/components/RelogioPrescricao";
import {
  calcularPrescricao,
  calcularDecursoPrazo,
  chaveUrgencia,
  isEncerrado,
  type DenunciaStatus,
} from "@/lib/prescricao";
import {
  listDenuncias,
  getDenuncia,
  lancarMovimento,
  alterarStatus,
  prorrogar,
  juntarOitiva,
  desentranharOitiva,
  atualizarObservacoes,
  atualizarNatureza,
  
  retificarDenunciado,
  adicionarDenunciado,
  excluirDenunciado,
  CARGOS_POLICIAIS,
  lavrarPortaria,
  alternarPublicacaoIpc,
  listMembrosMp,
  listAcessosMp,
  concederAcessoMp,
  revogarAcessoMp,
  excluirDenuncia,
  cancelarMovimento,
  excluirMovimentoSilencioso,

  registrarRecurso,
  certificarResultadoRecurso,
  certificarTransitoAdministrativo,
  adicionarDenunciante,
  atualizarDenunciante,
  removerDenunciante,
} from "@/lib/denuncias.functions";
import { contarObservacoesPorPad, contarObservacoesPorPolicial } from "@/lib/observacoes.functions";
import { OPMS } from "@/lib/personnel-options";


import { getSessionInfo } from "@/lib/usuarios.functions";
import { Gavel, FileText, Scale, ExternalLink, X, Users, Pencil, Stamp, Eye, Trash2, Download, ShieldCheck, Bell, MessageSquare, Copy, Mic, Plus, Search, Lock, ScrollText, ChevronRight, Send, UserRound, Mail, Handshake, Loader2, Paperclip } from "lucide-react";
import { aplicarModelo, modelosDe } from "@/lib/modelos-ato";
import { montarTeorAto } from "@/lib/teor-ato";
import { DocumentTemplate, exportDocumentToPdf, useDocumentRef } from "@/components/DocumentTemplate";
import { RichTextEditor, isHtmlAto, sanitizeAtoHtml } from "@/components/RichTextEditor";
import { exportAtoPdfV2, exportOficioPdf, exportTacPdf, exportProcessoCompleto, exportProcessoCompletoV2, previsualizarAtoPdf, type PreviaAtoPdf } from "@/lib/exportProcesso";
import { ExportAtoContext, useExportarAto } from "@/components/ExportAtoContext";
import { AtoAnexosUploader, type AtoAnexo } from "@/components/AtoAnexosUploader";
import { AtoAnexosLinks } from "@/components/AtoAnexosLinks";
import { IntimarDialog } from "@/components/IntimarDialog";
import { EncaminharMinutaDialog } from "@/components/EncaminharMinutaDialog";
import { getOficio } from "@/lib/oficios.functions";
import { pdfDoOficio } from "@/lib/pdf/oficio-pdf";
import { listTacs } from "@/lib/tac.functions";
import { pdfDoTac } from "@/lib/tac-pdf-dados";
import {
  enviarArquivoDocumento,
  lerArquivoDocumento,
  registrarDocumento,
  resumoDocumento,
  type DocumentoLido,
} from "@/lib/documentos-internos";
import { juntarDocumentoInterno, prepararDocumentoInterno } from "@/lib/peticoes.functions";
import { DocumentosInternos } from "@/components/DocumentosInternos";
import { JuntarPeticoesCheckbox, PeticoesDenuncia, usePeticoesExport } from "@/components/PeticoesDenuncia";
import { faxinaPeticoes } from "@/lib/peticoes.functions";
import { TarjasManager, TarjasStrip, type CorTarja } from "@/components/Tarja";
import { PortariaTemplate, exportPortariaToPdf, isPortariaDados, type PortariaDados } from "@/components/PortariaTemplate";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/corregedoria")({
  validateSearch: z.object({ id: z.string().uuid().optional() }),
  component: Corregedoria,
});

const STATUS_LIST: DenunciaStatus[] = [
  "novo",
  "aguardando_analise",
  "recebida",
  "em_analise",
  "em_investigacao",
  "concluso",
  "ag_decurso_prazo",
  "transito_julgado",
  "arquivada",
];
// Opções selecionáveis manualmente em "Movimentar status".
// "Trânsito em Julgado" NÃO aparece — só é atingido automaticamente pelo decurso.
const STATUS_LIST_MANUAL: DenunciaStatus[] = [
  "novo",
  "aguardando_analise",
  "recebida",
  "em_investigacao",
  "concluso",
  "ag_decurso_prazo",
  "arquivada",
];
const UNIDADES = OPMS;
const ESPECIES = [
  { v: "despacho", l: "Despacho", icon: FileText },
  { v: "decisao", l: "Decisão", icon: Scale },
  { v: "certidao", l: "Certidão", icon: ShieldCheck },
  { v: "ipc", l: "IPM", icon: Gavel },
  { v: "ata", l: "Ata", icon: Mic },
  { v: "nota_culpa", l: "Nota de Culpa", icon: FileText },
  { v: "termo_declaracoes", l: "Termo de Declarações", icon: Mic },
  { v: "auto_interrogatorio", l: "Auto de Qualificação de Interrogatório", icon: Mic },
] as const;
const ESPECIES_APFD = new Set(["nota_culpa", "termo_declaracoes", "auto_interrogatorio"]);
type EspecieAto = (typeof ESPECIES)[number]["v"];

/** Painel "Lançar ato" (estilo eproc): grupo, sigla e descrição de cada tipo de ato. */
const ATO_INFO: Record<EspecieAto, { grupo: "expediente" | "instrucao" | "final"; sigla: string; desc: string }> = {
  despacho: { grupo: "expediente", sigla: "DESP", desc: "Ordena providências de andamento: juntadas, intimações e diligências." },
  decisao: { grupo: "expediente", sigla: "DEC", desc: "Resolve questão do procedimento, com fundamentação." },
  certidao: { grupo: "expediente", sigla: "CERT", desc: "Atesta fato ocorrido no processo: prazo, intimação, juntada." },
  ata: { grupo: "instrucao", sigla: "ATA", desc: "Registra a oitiva de testemunha, denunciante ou denunciado." },
  nota_culpa: { grupo: "instrucao", sigla: "NC", desc: "Comunica ao preso o motivo da prisão, o condutor e as testemunhas." },
  termo_declaracoes: { grupo: "instrucao", sigla: "TD", desc: "Registra as declarações prestadas no APFD." },
  auto_interrogatorio: { grupo: "instrucao", sigla: "AQI", desc: "Qualifica e interroga o conduzido no APFD." },
  ipc: { grupo: "final", sigla: "SOL", desc: "Ato final: encerra a apuração e gera a SOLUÇÃO no modelo oficial." },
};
const GRUPOS_ATO = [
  { id: "expediente", titulo: "Expediente" },
  { id: "instrucao", titulo: "Instrução" },
  { id: "final", titulo: "Ato final" },
] as const;

function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function Corregedoria() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const sessionFn = useServerFn(getSessionInfo);
  const listFn = useServerFn(listDenuncias);
  const { data: session } = useQuery({ queryKey: ["session-info"], queryFn: () => sessionFn() });
  const { data: denuncias } = useQuery({ queryKey: ["denuncias"], queryFn: () => listFn() });
  const faxinaFn = useServerFn(faxinaPeticoes);
  // Expurgo dos PDFs de denunciantes vencidos (30 dias): uma vez por sessão.
  useEffect(() => {
    if (!session?.cargo || session.profile?.status !== "ativo") return;
    try {
      if (sessionStorage.getItem("faxina-peticoes")) return;
      sessionStorage.setItem("faxina-peticoes", "1");
    } catch {
      /* sem sessionStorage: roda assim mesmo */
    }
    faxinaFn().catch(() => undefined);
  }, [session?.cargo, session?.profile?.status, faxinaFn]);

  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<DenunciaStatus | "">("");
  const [selecionada, setSelecionada] = useState<string | null>(search.id ?? null);
  const [abaAtiva, setAbaAtiva] = useState<"tramitacao" | "decurso" | "recurso" | "concluidos">("tramitacao");

  useEffect(() => {
    if (search.id) setSelecionada(search.id);
  }, [search.id]);

  const isPendente = session && (session.profile?.status !== "ativo" || !session.cargo);

  const listaFiltrada = useMemo(() => {
    if (!denuncias) return [];
    const q = busca.toLowerCase().trim();
    return denuncias.filter((d) => {
      if (filtro && d.status !== filtro) return false;
      if (!q) return true;
      const alvo = [
        d.numero_protocolo,
        (d as any).numero_procedimento,
        d.denunciante_nome,
        d.unidade,
        d.ocorrencia_tipo,
        ...(d.denuncia_policiais ?? []).map((p) => `${p.nome} ${p.unidade ?? ""}`),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return alvo.includes(q);
    });
  }, [denuncias, busca, filtro]);

  const grupos = useMemo(() => {
    const tramitacao: DenunciaStatus[] = ["novo", "recebida", "aguardando_analise", "em_analise", "em_investigacao", "concluso"];
    const decurso: DenunciaStatus[] = ["ag_decurso_prazo"];
    const recurso: DenunciaStatus[] = ["em_recurso"];
    const concluidos: DenunciaStatus[] = ["transito_julgado", "arquivada"];
    const tram = listaFiltrada
      .filter((d) => tramitacao.includes(d.status as DenunciaStatus))
      .slice()
      .sort((a, b) => {
        const pa = calcularPrescricao({ prescricao_inicio: a.prescricao_inicio, acrescimos_dias: a.acrescimos_dias, status: a.status as DenunciaStatus });
        const pb = calcularPrescricao({ prescricao_inicio: b.prescricao_inicio, acrescimos_dias: b.acrescimos_dias, status: b.status as DenunciaStatus });
        return chaveUrgencia(pa) - chaveUrgencia(pb);
      });
    return {
      tramitacao: tram,
      decurso: listaFiltrada.filter((d) => decurso.includes(d.status as DenunciaStatus)),
      recurso: listaFiltrada.filter((d) => recurso.includes(d.status as DenunciaStatus)),
      concluidos: listaFiltrada.filter((d) => concluidos.includes(d.status as DenunciaStatus)),
    };
  }, [listaFiltrada]);

  if (isPendente) {
    return (
      <div className="min-h-screen">
        <Header />
        <div className="mx-auto max-w-md px-4 py-24 text-center text-sm text-muted-foreground">
          Cadastro pendente de aprovação —{" "}
          <Link to="/pendente" className="underline">
            ver status
          </Link>
          .
        </div>
      </div>
    );
  }

  const isDelegado =
    session?.cargo === "ssp" || session?.cargo=== "cmtg" || session?.cargo === "corregedor_geral" || (session?.cargo === "subcorregedor_geral" || session?.cargo === "corregedor_supervisor");

  const carregando = !denuncias;

  function onSelect(idSel: string) {
    setSelecionada(idSel);
    navigate({ search: { id: idSel } });
    if (typeof window !== "undefined") {
      requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    }
  }

  function onVoltar() {
    setSelecionada(null);
    navigate({ search: {} });
  }

  const abas: { key: "tramitacao" | "decurso" | "recurso" | "concluidos"; label: string; itens: ItemKanban[]; vazio: string; modo: "prescricao" | "decurso" | "suspenso" }[] = [
    { key: "tramitacao", label: "Em Tramitação", itens: grupos.tramitacao, vazio: "Nada em tramitação.", modo: "prescricao" },
    { key: "decurso", label: "Ag. Decurso do Prazo", itens: grupos.decurso, vazio: "Nenhum procedimento aguardando decurso.", modo: "decurso" },
    { key: "recurso", label: "Em Recurso", itens: grupos.recurso, vazio: "Nenhum procedimento em recurso.", modo: "suspenso" },
    { key: "concluidos", label: "Concluídas", itens: grupos.concluidos, vazio: "Nenhum procedimento concluído.", modo: "suspenso" },
  ];
  const abaCorrente = abas.find((a) => a.key === abaAtiva)!;

  return (
    <div className="min-h-screen">
      <Header />
      <div className="mx-auto max-w-[1400px] px-4 py-6">
        {selecionada ? (
          <>
            <div className="mb-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onVoltar}
                className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-2"
              >
                ← Voltar
              </button>
              {isDelegado && (
                <Link
                  to="/usuarios"
                  className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-surface-2"
                >
                  <Users className="h-3.5 w-3.5" /> Usuários
                </Link>
              )}
            </div>
            <Autuacao id={selecionada} cargo={session?.cargo ?? null} onDeleted={onVoltar} />
          </>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <div className="eyebrow">Autos</div>
                <h1 className="mt-1 font-serif text-3xl">Corregedoria</h1>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{denuncias?.length ?? 0} procedimentos</span>
                {isDelegado && (
                  <Link
                    to="/usuarios"
                    className="ml-2 flex items-center gap-1 rounded-md border border-border px-2 py-1 hover:bg-surface-2"
                  >
                    <Users className="h-3.5 w-3.5" /> Usuários
                  </Link>
                )}
              </div>
            </div>

            {/* Busca e filtros rápidos */}
            <div className="surface mb-4 flex flex-wrap items-center gap-2 p-3">
              <input
                placeholder="Buscar por protocolo, denunciante, policial, natureza..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="min-w-[220px] flex-1 rounded-md border border-border bg-input px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap gap-1">
                <FiltroChip label="Todos" ativo={filtro === ""} onClick={() => setFiltro("")} />
                {STATUS_LIST.map((s) => (
                  <FiltroChip
                    key={s}
                    label={STATUS_LABEL[s]}
                    ativo={filtro === s}
                    onClick={() => setFiltro(filtro === s ? "" : s)}
                  />
                ))}
              </div>
            </div>

            {/* Abas */}
            <div className="mb-3 flex flex-wrap items-center gap-1 border-b border-border">
              {abas.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => setAbaAtiva(a.key)}
                  className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm transition ${
                    abaAtiva === a.key
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {a.label}
                  <span className="tabular rounded-full bg-surface-2 px-2 py-0.5 text-[11px]">
                    {a.itens.length}
                  </span>
                </button>
              ))}
            </div>

            <ListaProcessos
              itens={abaCorrente.itens}
              carregando={carregando}
              vazioLabel={abaCorrente.vazio}
              modo={abaCorrente.modo}
              onSelect={onSelect}
            />
          </>
        )}
      </div>
    </div>
  );
}

function FiltroChip({ label, ativo, onClick }: { label: string; ativo: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-xs transition ${
        ativo
          ? "border-primary/60 bg-primary/15 text-primary-foreground"
          : "border-border text-muted-foreground hover:bg-surface-2"
      }`}
    >
      {label}
    </button>
  );
}

interface ItemKanban {
  id: string;
  numero_protocolo: string;
  numero_procedimento?: string | null;
  status: string;
  ocorrencia_tipo: string | null;
  unidade: string | null;
  termo_inicial: string;
  prescricao_inicio?: string | null;
  acrescimos_dias: number;
  concluido_em?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  denuncia_policiais?: { nome: string; unidade: string | null }[] | null;
  denuncia_tarjas?: { id: string; cor: string; texto: string }[] | null;
}


function ListaProcessos({
  itens,
  carregando,
  vazioLabel,
  modo,
  onSelect,
}: {
  itens: ItemKanban[];
  carregando: boolean;
  vazioLabel: string;
  modo: "prescricao" | "decurso" | "suspenso";
  onSelect: (id: string) => void;
}) {
  if (carregando) {
    return (
      <div className="surface overflow-hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="animate-pulse border-b border-border/60 p-3 last:border-0">
            <div className="h-4 w-full rounded bg-surface-2" />
          </div>
        ))}
      </div>
    );
  }
  if (itens.length === 0) {
    return (
      <div className="surface grid place-items-center p-16 text-center text-sm text-muted-foreground">
        <div className="mb-3 grid h-12 w-12 place-items-center rounded-full border border-border text-lg opacity-70">∅</div>
        {vazioLabel}
      </div>
    );
  }
  return (
    <div className="surface overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-border bg-surface-2/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Número</th>
            <th className="px-3 py-2 font-medium">Natureza</th>
            <th className="px-3 py-2 font-medium">Denunciado · Unidade</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 text-right font-medium">Prazo</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((d) => (
            <LinhaProcesso key={d.id} d={d} modo={modo} onSelect={onSelect} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LinhaProcesso({
  d,
  modo,
  onSelect,
}: {
  d: ItemKanban;
  modo: "prescricao" | "decurso" | "suspenso";
  onSelect: (id: string) => void;
}) {
  const prescr = calcularPrescricao({
    prescricao_inicio: d.prescricao_inicio,
    acrescimos_dias: d.acrescimos_dias,
    status: d.status as DenunciaStatus,
  });
  const decurso = modo === "decurso" ? calcularDecursoPrazo(d.concluido_em ?? null) : null;
  const denunciados = (d.denuncia_policiais ?? []).map((p) => p.nome).join(", ") || "—";

  let prazoCell: React.ReactNode = <span className="text-muted-foreground">—</span>;
  if (modo === "prescricao") {
    const cls = prescr.prescrita
      ? "text-clock-danger"
      : prescr.nivel === "danger"
        ? "text-clock-danger"
        : prescr.nivel === "warn"
          ? "text-clock-warn"
          : "text-clock-safe";
    prazoCell = prescr.aguardandoPortaria ? (
      <span className="text-xs text-muted-foreground" title="O contador de prescrição começa com a lavratura da Portaria">
        Aguarda Portaria
      </span>
    ) : (
      <span className={`tabular ${cls}`}>
        {prescr.prescrita
          ? `Prescrita há ${Math.abs(prescr.diasRestantes)}d`
          : `${prescr.diasRestantes}d`}
      </span>
    );
  } else if (modo === "decurso" && decurso) {
    prazoCell = (
      <span className={`tabular ${decurso.vencido ? "text-clock-danger" : "text-clock-warn"}`}>
        {decurso.vencido ? "Prazo vencido" : `${decurso.diasRestantes}d`}
      </span>
    );
  } else if (modo === "suspenso") {
    prazoCell = <span className="text-xs text-muted-foreground">Contador suspenso</span>;
  }

  return (
    <tr
      onClick={() => onSelect(d.id)}
      className="relative cursor-pointer border-b border-border/60 transition hover:bg-surface-2 last:border-0"
    >
      <td className="relative px-3 py-2.5 tabular text-xs text-muted-foreground whitespace-nowrap">
        <TarjasStrip tarjas={(d.denuncia_tarjas ?? []) as { id: string; cor: CorTarja; texto: string }[]} />
        <NumeroProcedimento d={d} />
      </td>
      <td className="px-3 py-2.5">
        <div className="line-clamp-1 font-medium">{d.ocorrencia_tipo || "Sem natureza"}</div>
      </td>
      <td className="px-3 py-2.5 text-xs text-muted-foreground">
        <div className="line-clamp-1">{denunciados} · {d.unidade || "sem unidade"}</div>
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        <StatusBadge status={d.status as DenunciaStatus} />
      </td>
      <td className="px-3 py-2.5 text-right whitespace-nowrap">{prazoCell}</td>
    </tr>
  );
}




function Autuacao({ id, cargo, onDeleted }: { id: string; cargo: string | null; onDeleted?: () => void }) {
  const qc = useQueryClient();
  const getFn = useServerFn(getDenuncia);
  const { data, isLoading } = useQuery({
    queryKey: ["denuncia", id],
    queryFn: () => getFn({ data: { id } }),
  });
  const sessionInfoFn = useServerFn(getSessionInfo);
  const { data: session } = useQuery({ queryKey: ["session-info"], queryFn: () => sessionInfoFn() });

  const podeRetificar =
    cargo === "ssp" || cargo=== "cmtg" || cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor") || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor");
  const podeEditarCargo = cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor");

  const podeExcluir = cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor");
  const podeExcluirMovSilencioso = cargo === "corregedor_geral" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor");

  const [dialog, setDialog] = useState<
    | { kind: "status" }
    | { kind: "portaria" }
    | {
        kind: "verAto";
        movimentoId?: string;
        especie: "despacho" | "decisao" | "portaria" | "mandado" | "ata";
        teor: string;
        quando: string;
        prolator: string;
        cargo: string;
        portariaDados?: unknown;
      }
    | { kind: "prorrogar" }
    | { kind: "oitiva" }
    | { kind: "retificar"; policial: { id: string; nome: string; rg_funcional: string | null; unidade: string | null; cargo: string | null } }
    | { kind: "excluirDenunciado"; policial: { id: string; nome: string; rg_funcional: string | null; unidade: string | null } }
    | { kind: "excluir" }
    | { kind: "cancelarMov"; movimento_id: string; resumo: string }
    | { kind: "excluirMov"; movimento_id: string; resumo: string }
    | { kind: "convocacao" }
    | { kind: "textoDiscord"; teor: string; numeroProtocolo: string; prolatorNome: string; prolatorCargo: string }

    | { kind: "recurso" }
    | { kind: "resultadoRecurso" }
    | { kind: "transitoAdmin" }
    | { kind: "intimar" }
    | null
  >(null);

  const lancarFn = useServerFn(lancarMovimento);
  const prepararDocFn = useServerFn(prepararDocumentoInterno);
  const juntarDocFn = useServerFn(juntarDocumentoInterno);
  // Documento (PDF ou transcript do ticket) juntado com a certidão.
  const [docCertidao, setDocCertidao] = useState<DocumentoLido | null>(null);
  const [lendoDoc, setLendoDoc] = useState(false);
  const docCertidaoRef = useRef<HTMLInputElement>(null);
  const [especie, setEspecie] = useState<(typeof ESPECIES)[number]["v"] | null>(null);
  const [ataDepoente, setAtaDepoente] = useState("");
  const [teor, setTeor] = useState("");
  const [ipcUnidade, setIpcUnidade] = useState<string>("");
  const [ipcIdent, setIpcIdent] = useState<string>("");
  const [anexos, setAnexos] = useState<AtoAnexo[]>([]);
  const [buscaAto, setBuscaAto] = useState("");
  const [modeloId, setModeloId] = useState("");
  const [gerandoPrevia, setGerandoPrevia] = useState(false);
  const [previa, setPrevia] = useState<PreviaAtoPdf | null>(null);
  const [lancarAberto, setLancarAberto] = useState(false);
  const [encaminhando, setEncaminhando] = useState(false);
  const getOficioFn = useServerFn(getOficio);
  const [baixandoOficio, setBaixandoOficio] = useState<string | null>(null);
  const listTacsFn = useServerFn(listTacs);
  const { data: dadosTacs } = useQuery({
    queryKey: ["tacs"],
    queryFn: () => listTacsFn(),
    enabled: isInternalRole((session as { cargo?: string | null } | undefined)?.cargo ?? null),
    retry: false,
  });
  const tacsDoProcesso = (dadosTacs?.tacs ?? []).filter((t) => t.origem_denuncia_id === id);
  const tacVigente = tacsDoProcesso.find((t) => t.status === "em_cumprimento") ?? null;
  const [baixandoTac, setBaixandoTac] = useState<string | null>(null);
  async function baixarTac(numero: string) {
    const t = (dadosTacs?.tacs ?? []).find((x) => x.numero === numero);
    if (!t) return toast.error("TAC não encontrado.");
    setBaixandoTac(numero);
    try {
      await exportTacPdf(pdfDoTac(t, dadosTacs?.config ?? null));
    } catch (e) {
      toast.error((e as Error)?.message || "Falha ao gerar o PDF do TAC.");
    } finally {
      setBaixandoTac(null);
    }
  }
  async function baixarOficio(numero: string) {
    setBaixandoOficio(numero);
    try {
      const o = await getOficioFn({ data: { numero } });
      await exportOficioPdf(pdfDoOficio(o));
    } catch (e) {
      toast.error((e as Error)?.message || "Falha ao gerar o PDF do ofício.");
    } finally {
      setBaixandoOficio(null);
    }
  }
  // Esc fecha a pré-visualização do PDF.
  useEffect(() => {
    if (!previa) return;
    const aoTeclar = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      URL.revokeObjectURL(previa.url);
      setPrevia(null);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [previa]);

  const obsFn = useServerFn(atualizarObservacoes);
  const [obsPub, setObsPub] = useState<string | null>(null);
  const [obsInt, setObsInt] = useState<string | null>(null);
  useEffect(() => {
    if (data?.denuncia) {
      setObsPub(data.denuncia.obs_denunciante ?? "");
      setObsInt(data.denuncia.obs_internas ?? "");
    }
  }, [data?.denuncia]);

  

  /** Teor como será gravado (o mesmo usado na pré-visualização do PDF). */
  function montarTeorFinal(): string {
    if (!especie) throw new Error("Selecione uma espécie.");
    return montarTeorAto(
      especie,
      sanitizeAtoHtml(teor),
      { ataDepoente, ipcUnidade, ipcIdent },
      data?.denuncia.numero_procedimento ?? data?.denuncia.numero_protocolo ?? "",
    );
  }
  function anexosDoAto(): AtoAnexo[] {
    return especie === "despacho" || especie === "decisao" || especie === "certidao" || (especie && ESPECIES_APFD.has(especie))
      ? anexos
      : [];
  }

  const mLancar = useMutation({
    mutationFn: async () => {
      if (!especie) throw new Error("Selecione uma espécie.");
      const teorFinal = montarTeorFinal();
      const doc = especie === "certidao" ? docCertidao : null;
      // Envia o arquivo antes; só registra a juntada depois que a certidão existir.
      const path = doc ? await enviarArquivoDocumento(doc, id, prepararDocFn) : null;
      const r = await lancarFn({
        data: { denuncia_id: id, especie, teor: teorFinal, anexos: anexosDoAto() },
      });
      if (doc && path) {
        try {
          if (!r.id) throw new Error("certidão sem identificação");
          await registrarDocumento(doc, id, path, juntarDocFn, r.id);
        } catch (e) {
          toast.error(
            `A certidão foi lançada, mas o documento não foi juntado (${e instanceof Error ? e.message : "erro"}). Junte-o pelo quadro "Documentos juntados pela Corregedoria".`,
          );
        }
      }
      return r;
    },
    onSuccess: () => {
      setDocCertidao(null);
      qc.invalidateQueries({ queryKey: ["peticoes", id] });
      setTeor("");
      setAnexos([]);
      setAtaDepoente("");
      setModeloId("");
      setEspecie(null);
      setLancarAberto(false);
      qc.invalidateQueries({ queryKey: ["denuncia", id] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
    },
  });
  const mObs = useMutation({
    mutationFn: () =>
      obsFn({ data: { denuncia_id: id, obs_denunciante: obsPub, obs_internas: obsInt } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["denuncia", id] }),
  });
  const desentranharFn = useServerFn(desentranharOitiva);
  const mDesentranhar = useMutation({
    mutationFn: (oitiva_id: string) =>
      desentranharFn({
        data: { oitiva_id, motivo: "Desentranhada por decisão do condutor." },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["denuncia", id] }),
  });

  const publicarFn = useServerFn(alternarPublicacaoIpc);
  const mPublicar = useMutation({
    mutationFn: (args: { id: string; publicado: boolean }) =>
      publicarFn({ data: { movimento_id: args.id, publicado: args.publicado } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["denuncia", id] }),
  });
  const excluirFn = useServerFn(excluirDenuncia);
  const mExcluir = useMutation({
    mutationFn: (protocolo: string) => excluirFn({ data: { id, confirmar_protocolo: protocolo } }),
    onSuccess: () => {
      setDialog(null);
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      qc.removeQueries({ queryKey: ["denuncia", id] });
      onDeleted?.();
    },
  });

  if (isLoading || !data) {
    return <div className="surface p-8 text-sm text-muted-foreground">Carregando autos...</div>;
  }

  const { denuncia, policiais, movimentos, oitivas } = data;
  const isApfd = (denuncia as { tipo_procedimento?: string | null }).tipo_procedimento === "apfd";
  const status = denuncia.status as DenunciaStatus;
  const suspenso = isEncerrado(status);
  const decurso =
    status === "ag_decurso_prazo" ? calcularDecursoPrazo(denuncia.concluido_em ?? null) : null;
  const podeRegistrarRecurso =
    status === "ag_decurso_prazo" &&
    !denuncia.certidao_gerada &&
    (cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor"));
  const podeCertificarResultado =
    status === "em_recurso" &&
    (cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor"));
  const temIpcLavrado = movimentos.some(
    (m) => m.especie === "ipc" && !(m as { cancelado_em?: string | null }).cancelado_em,
  );
  const podeCertificarTransitoAdmin =
    temIpcLavrado &&
    !denuncia.certidao_gerada &&
    status !== "transito_julgado" &&
    status !== "arquivada" &&
    status !== "em_recurso" &&
    (cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor"));
  const isInternoCorregedoria =
    cargo === "ssp" || cargo=== "cmtg" || cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor");

  // Botões "Exportar PDF" de cada ato: mesmo modelo vetorial do processo completo.
  const exportarAto = (movimentoId: string) =>
    exportAtoPdfV2({ denuncia, policiais, movimentos: movimentos as never }, movimentoId);

  const portariaMov = movimentos.find((m) => m.especie === "portaria");

  // ---------- Painel "Lançar ato" ----------
  const perfil = session?.profile as {
    nome?: string;
    posto_graduacao?: string | null;
    matricula?: string | null;
    rg?: string | null;
  } | null;
  const cargoRotulo = cargo ? ((ROTULOS_CARGO as Record<string, string>)[cargo] ?? null) : null;
  const policiaisModelo = policiais.map((p) => ({
    nome: p.nome,
    cargo: (p as { cargo?: string | null }).cargo ?? null,
    re: p.rg_funcional,
  }));
  const procedimentoAtual = denuncia.numero_procedimento ?? denuncia.numero_protocolo;
  const tipoProc = (denuncia as { tipo_procedimento?: string | null }).tipo_procedimento;
  const proximoEvento = movimentos.length + 1;
  const proximoEventoLabel = String(proximoEvento).padStart(2, "0");
  const rotuloAto = (v: EspecieAto, l: string) =>
    v === "ipc" ? (isApfd ? "APFD — Solução" : tipoProc === "sindicancia" ? "SINDPM — Solução" : "IPM — Solução") : l;
  const especiesVisiveis = ESPECIES.filter((e) => isApfd || !ESPECIES_APFD.has(e.v));
  const termoBusca = semAcento(buscaAto.trim());
  const especiesFiltradas = especiesVisiveis.filter(
    (e) => !termoBusca || semAcento(`${rotuloAto(e.v, e.l)} ${ATO_INFO[e.v].sigla}`).includes(termoBusca),
  );
  const especieAtual = especie ? ESPECIES.find((e) => e.v === especie) ?? null : null;
  const modelosDisponiveis = especie ? modelosDe(especie, { apfd: isApfd }) : [];
  const temModeloOficial = especie !== null && ESPECIES_APFD.has(especie);

  /** Texto pré-preenchido dos atos do APFD (Nota de Culpa, Termo, Auto). */
  function textoPreenchido(v: EspecieAto): string | null {
    const autor = { posto: perfil?.posto_graduacao ?? null, nome: perfil?.nome ?? "", cargo: cargoRotulo };
    if (v === "nota_culpa") {
      return montarNotaCulpa({
        autorPosto: autor.posto,
        autorNome: autor.nome,
        autorRe: perfil?.matricula || perfil?.rg || "",
        policiais: policiaisModelo.map((p) => ({ nome: p.nome, cargo: p.cargo, re: p.re })),
        hoje: new Date(),
        autorCargo: cargoRotulo,
      });
    }
    if (v === "termo_declaracoes") return montarTermoDeclaracoes({ autor, hoje: new Date() });
    if (v === "auto_interrogatorio") {
      return montarAutoInterrogatorio({
        autor,
        policiais: policiaisModelo.map((p) => ({ nome: p.nome, cargo: p.cargo })),
        hoje: new Date(),
      });
    }
    return null;
  }

  function limparFormularioAto() {
    setEspecie(null);
    setTeor("");
    setAnexos([]);
    setDocCertidao(null);
    setAtaDepoente("");
    setModeloId("");
  }

  function selecionarEspecie(v: EspecieAto) {
    if (especie === v) {
      // Recolher ao clicar na espécie ativa
      limparFormularioAto();
      return;
    }
    setAnexos([]);
    const pre = textoPreenchido(v);
    setTeor(pre ?? "");
    setModeloId(pre ? "oficial" : "");
    if (v === "ipc") {
      setIpcUnidade((denuncia.unidade as string | null) ?? "");
      setIpcIdent(
        policiais.length
          ? policiais.map((p) => `${p.nome}${p.rg_funcional ? ` — ${p.rg_funcional}` : ""}`).join("; ")
          : "",
      );
    }
    setEspecie(v);
  }

  function escolherModelo(idModelo: string) {
    if (!especie) return;
    let novo: string | null;
    if (idModelo === "") novo = "";
    else if (idModelo === "oficial") novo = textoPreenchido(especie);
    else {
      const m = modelosDisponiveis.find((x) => x.id === idModelo);
      novo = m ? aplicarModelo(m, { procedimento: procedimentoAtual, policiais: policiaisModelo }) : null;
    }
    if (novo === null) return;
    const textoAtual = teor.replace(/<[^>]+>/g, "").trim();
    if (textoAtual && !window.confirm("Substituir o texto atual pelo modelo selecionado?")) return;
    setModeloId(idModelo);
    setTeor(novo);
  }

  function previsualizarAto() {
    if (!especie) return;
    let teorFinal: string;
    try {
      teorFinal = montarTeorFinal();
    } catch (e) {
      toast.error((e as Error).message);
      return;
    }
    setGerandoPrevia(true);
    previsualizarAtoPdf(
      { denuncia, policiais, movimentos: movimentos as never },
      {
        id: "previa",
        especie,
        teor: teorFinal,
        prolator_nome: perfil?.nome ?? "",
        prolator_cargo: cargo ?? "",
        criado_em: new Date().toISOString(),
        anexos: anexosDoAto(),
      },
      proximoEvento,
    )
      .then((p) => setPrevia(p))
      .catch((e) => toast.error((e as Error)?.message || "Falha ao gerar a pré-visualização."))
      .finally(() => setGerandoPrevia(false));
  }

  function fecharPrevia() {
    if (previa) URL.revokeObjectURL(previa.url);
    setPrevia(null);
  }

  return (
    <ExportAtoContext.Provider value={exportarAto}>
    <div className="space-y-4">
      {/* Cabeçalho do processo (estilo eproc): identificação à esquerda, prescrição e portaria à direita */}
      <div className="surface flex flex-wrap items-start justify-between gap-4 p-5">
        <div className="min-w-0 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Processo</div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="font-serif text-2xl">
              <NumeroProcedimento d={denuncia} />
            </h2>
            {denuncia.numero_procedimento && (
              <span className="tabular font-mono text-xs text-muted-foreground">Protocolo {denuncia.numero_protocolo}</span>
            )}
            {!denuncia.numero_procedimento && cargo && CARGOS_INSTAURACAO.includes(cargo) && (
              <InstaurarProcedimentoBotao denunciaId={denuncia.id} />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={status} />
              <NaturezaInline
                denunciaId={denuncia.id}
                valor={denuncia.ocorrencia_tipo ?? null}
                podeEditar={cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor")}
              />

              {decurso && (
                <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-200">
                  {decurso.vencido
                    ? "Prazo de recurso vencido"
                    : `Recurso: ${decurso.diasRestantes === 1 ? "1 dia restante" : `${decurso.diasRestantes} dias restantes`}`}
                </span>
              )}
              {isInternoCorregedoria && (
                <ObservacoesIndicador denunciaId={denuncia.id} numero={(denuncia.numero_procedimento ?? denuncia.numero_protocolo)} />
              )}
          </div>
          <div>
              <TarjasManager
                denunciaId={denuncia.id}
                tarjas={((data.tarjas ?? []) as { id: string; cor: string; texto: string }[]).map((t) => ({
                  id: t.id,
                  cor: t.cor as CorTarja,
                  texto: t.texto,
                }))}
                podeEditar={cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor")}
              />
          </div>
        </div>
        <div className="flex flex-wrap items-stretch gap-2.5">
          {tacVigente && (
            <Link
              to="/tac"
              search={{ id: tacVigente.id }}
              className="flex min-w-[200px] flex-col gap-0.5 rounded-lg border border-sky-400/50 bg-sky-400/10 px-3.5 py-2.5 hover:bg-sky-400/15"
            >
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-sky-200">Suspenso por TAC</span>
              <span className="text-sm font-semibold">TAC nº {tacVigente.numero}</span>
              <span className="text-[11px] text-muted-foreground">
                até {tacVigente.fim ? new Date(`${tacVigente.fim}T12:00:00-03:00`).toLocaleDateString("pt-BR") : "—"} · prescrição suspensa
              </span>
            </Link>
          )}
          <RelogioPrescricao
            prescricao_inicio={(denuncia as { prescricao_inicio?: string | null }).prescricao_inicio ?? null}
            acrescimos_dias={denuncia.acrescimos_dias}
            status={status}
            interrupcoes_count={denuncia.interrupcoes_count}
            variant="compact"
          />
          <div className="flex min-w-[170px] flex-col gap-0.5 rounded-lg border border-border bg-background/40 px-3.5 py-2.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              {isApfd ? "APFD" : "Portaria"}
            </span>
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <span className={`h-2 w-2 rounded-full ${portariaMov ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden />
              {portariaMov
                ? `Lavrad${isApfd ? "o" : "a"} em ${new Date(portariaMov.criado_em).toLocaleDateString("pt-BR")}`
                : `Não lavrad${isApfd ? "o" : "a"}`}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {portariaMov ? "Contador de prescrição iniciado" : "Lavrar inicia o contador (15 dias)"}
            </span>
          </div>
        </div>
      </div>

      {/* Ações do processo */}
      <nav aria-label="Ações do processo" className="surface flex flex-wrap items-center gap-1.5 px-4 py-2.5">
        <span className="mr-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">Ações</span>
        <button
          onClick={() => {
            if (!denuncia.numero_procedimento) {
              toast.error(isApfd ? "Instaure o procedimento antes de lavrar o APFD." : "Instaure o procedimento (IPM, Sindicância ou APFD) antes de lavrar a Portaria.");
              return;
            }
            if (portariaMov) {
              if (
                !window.confirm(
                  isApfd ? "Já existe um APFD lavrado. Lavrar outro reinicia o contador de prescrição (15 dias). Deseja prosseguir?" : "Já existe uma portaria lavrada. Lavrar outra reinicia o contador de prescrição (15 dias). Deseja prosseguir?",
                )
              )
                return;
            }
            setDialog({ kind: "portaria" });
          }}
          disabled={suspenso}
          className={portariaMov
            ? "inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-40"
            : "inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40"}
        >
          <Stamp className="h-3.5 w-3.5" aria-hidden />
          {isApfd ? (portariaMov ? "Lavrar novo APFD" : "Lavrar APFD") : portariaMov ? "Lavrar nova portaria" : "Lavrar portaria"}
        </button>
        {portariaMov && (
          <button
            onClick={() =>
              setDialog({
                kind: "verAto",
                movimentoId: portariaMov.id,
                especie: "portaria",
                teor: portariaMov.teor,
                quando: portariaMov.criado_em,
                prolator: portariaMov.prolator_nome,
                cargo: portariaMov.prolator_cargo as string,
                portariaDados: portariaMov.portaria_dados,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-40"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden /> {isApfd ? "Ver APFD" : "Ver portaria"}
          </button>
        )}
        <button
          onClick={() => setDialog({ kind: "convocacao" })}
          disabled={suspenso}
          className="inline-flex items-center gap-1.5 rounded-md border border-primary/60 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20 disabled:opacity-40"
        >
          Expedir convocação
        </button>
        {isInternoCorregedoria && (
          <Link
            to="/oficios"
            search={{ novo: true, processo: id }}
            title="Redigir um ofício vinculado a este processo"
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            <Mail className="h-3.5 w-3.5" aria-hidden /> Expedir ofício
          </Link>
        )}
        {isInternoCorregedoria && !tacVigente && (
          <Link
            to="/tac"
            search={{ novo: true, processo: id }}
            title="Propor Termo de Ajustamento de Conduta (o processo fica suspenso enquanto durar o ajuste)"
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            <Handshake className="h-3.5 w-3.5" aria-hidden /> Propor TAC
          </Link>
        )}
        <button
          onClick={() => setDialog({ kind: "prorrogar" })}
          disabled={suspenso}
          title="Prorrogar o prazo em 30 dias (remarcação de oitiva)"
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-40"
        >
          Prorrogar +30 dias
        </button>
        <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden />
            <button
              onClick={() => setDialog({ kind: "status" })}
              className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
            >
              Movimentar status
            </button>
            {(cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor")) && (
              <button
                onClick={() => setDialog({ kind: "intimar" })}
                title="Intimar usuário interno"
                className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
              >
                <Bell className="h-3.5 w-3.5" /> Intimar
              </button>
            )}
            {podeRegistrarRecurso && (
              <button
                onClick={() => setDialog({ kind: "recurso" })}
                title="Certificar e juntar recurso administrativo aos autos"
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-100 hover:bg-amber-500/20"
              >
                Registrar recurso
              </button>
            )}
            {podeCertificarResultado && (
              <button
                onClick={() => setDialog({ kind: "resultadoRecurso" })}
                title="Certificar o resultado do julgamento do recurso"
                className="inline-flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-xs text-violet-100 hover:bg-violet-500/20"
              >
                Certificar resultado
              </button>
            )}
            {podeCertificarTransitoAdmin && (
              <button
                onClick={() => setDialog({ kind: "transitoAdmin" })}
                title="Certificar trânsito em julgado administrativo (IPM sem sanção)"
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-100 hover:bg-emerald-500/20"
              >
                Certificar trânsito administrativo
              </button>
            )}
        <button
          onClick={() => setDialog({ kind: "oitiva" })}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-40"
        >
          Juntar oitiva
        </button>
        <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden />
            {(cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor" || cargo === "corregedor") && (
              <ExportarProcessoBtn
                denunciaId={id}
                denuncia={denuncia}
                policiais={policiais}
                movimentos={movimentos as never}
              />
            )}
        <span className="flex-1" aria-hidden />
            {podeExcluir && (
              <button
                onClick={() => setDialog({ kind: "excluir" })}
                title="Excluir procedimento definitivamente"
                className="inline-flex items-center gap-1 rounded-md border border-destructive/40 px-3 py-1.5 text-xs text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Excluir
              </button>
            )}
      </nav>

      {/* Capa do processo */}
      <div className="surface overflow-hidden">
        <div className="border-b border-border px-5 py-3">
          <h3 className="font-serif text-lg">Capa do processo</h3>
        </div>
        <div className="grid lg:grid-cols-2">
          <dl className="border-b border-border text-sm lg:border-b-0 lg:border-r">
            <CapaLinha k="Natureza">{denuncia.ocorrencia_tipo || "—"}</CapaLinha>
            <CapaLinha k="Ocorrência">
              {denuncia.ocorrencia_data
                ? new Date(denuncia.ocorrencia_data).toLocaleDateString("pt-BR")
                : "—"}{" "}
              {denuncia.ocorrencia_hora ?? ""}
              {denuncia.ocorrencia_local && (
                <span className="text-muted-foreground"> · {denuncia.ocorrencia_local}</span>
              )}
            </CapaLinha>
            <CapaLinha k="Instaurada">
              {denuncia.instaurada_em
                ? new Date(denuncia.instaurada_em).toLocaleDateString("pt-BR")
                : "Não instaurada"}
            </CapaLinha>
            <CapaLinha k="Prescrição" ultima>
              {(denuncia as { prescricao_inicio?: string | null }).prescricao_inicio ? (
                <span>
                  contador desde{" "}
                  <span className="tabular">
                    {new Date((denuncia as { prescricao_inicio: string }).prescricao_inicio).toLocaleDateString("pt-BR")}
                  </span>{" "}
                  <span className="text-muted-foreground">(Portaria)</span>
                </span>
              ) : (
                <span className="text-muted-foreground">aguardando a lavratura da Portaria</span>
              )}
            </CapaLinha>
          </dl>
          <div className="text-sm">
            <div className="border-b border-border bg-background/40 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Partes
            </div>
            <div className="grid gap-2 border-b border-border px-4 py-3 sm:grid-cols-[120px_minmax(0,1fr)]">
              <span className="pt-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Denunciante</span>
              <div>
                <DenunciantesBlock
                  principal={{
                    nome: denuncia.denunciante_nome ?? null,
                    identificador: (denuncia as { denunciante_identificador?: string | null }).denunciante_identificador ?? null,
                    contato: (denuncia as { denunciante_contato?: string | null }).denunciante_contato ?? null,
                    anonimo: !!denuncia.denunciante_anonimo,
                  }}
                  adicionais={((data as { denunciantesAdicionais?: DenuncianteAdicional[] }).denunciantesAdicionais ?? [])}
                  denunciaId={denuncia.id}
                  podeGerenciar={cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor")}
                  onChanged={() => qc.invalidateQueries({ queryKey: ["denuncia", id] })}
                />
              </div>
            </div>
            <div className="grid gap-2 px-4 py-3 sm:grid-cols-[120px_minmax(0,1fr)]">
              <span className="pt-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {policiais.length > 1 ? "Denunciados" : "Denunciado"}
              </span>
              <div className="flex flex-col gap-1">
                {policiais.map((p) => (
                  <div key={p.id} className="flex items-center gap-2">
                    <span>
                      {p.nome}
                      {p.rg_funcional && <span className="text-muted-foreground"> · {p.rg_funcional}</span>}
                      {p.unidade && <span className="text-muted-foreground"> · {p.unidade}</span>}
                      {(p as { cargo?: string | null }).cargo && (
                        <span className="text-muted-foreground"> · {(p as { cargo?: string | null }).cargo}</span>
                      )}
                    </span>
                    {podeRetificar && (
                      <button
                        type="button"
                        title="Retificar denunciado"
                        aria-label={`Retificar ${p.nome}`}
                        onClick={() =>
                          setDialog({
                            kind: "retificar",
                            policial: {
                              id: p.id,
                              nome: p.nome,
                              rg_funcional: p.rg_funcional ?? null,
                              unidade: p.unidade ?? null,
                              cargo: (p as { cargo?: string | null }).cargo ?? null,
                            },
                          })
                        }
                        className="rounded-md border border-border p-1 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {podeRetificar && (
                      <button
                        type="button"
                        title="Excluir do polo passivo"
                        aria-label={`Excluir ${p.nome} do polo passivo`}
                        onClick={() =>
                          setDialog({
                            kind: "excluirDenunciado",
                            policial: {
                              id: p.id,
                              nome: p.nome,
                              rg_funcional: p.rg_funcional ?? null,
                              unidade: p.unidade ?? null,
                            },
                          })
                        }
                        className="rounded-md border border-border p-1 text-muted-foreground hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {podeRetificar && (
                      <ObservacoesPolicialBadge nome={p.nome} matricula={p.rg_funcional ?? null} />
                    )}
                  </div>
                ))}
                {podeRetificar && (
                  <button
                    type="button"
                    onClick={() =>
                      setDialog({
                        kind: "retificar",
                        policial: { id: "", nome: "", rg_funcional: null, unidade: null, cargo: null },
                      })
                    }
                    className="mt-1 inline-flex w-fit items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" /> Adicionar denunciado
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        <details className="group border-t border-border px-5 py-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground">
            <ChevronRight className="h-3.5 w-3.5 text-primary transition-transform group-open:rotate-90" aria-hidden />
            Relato da denúncia{(denuncia.links as string[]).length > 0 ? " e links" : ""}
            <span className="ml-2 hidden min-w-0 flex-1 truncate font-normal normal-case tracking-normal text-muted-foreground/80 group-open:hidden sm:inline">
              {denuncia.relato}
            </span>
          </summary>
          <p className="mt-2 whitespace-pre-wrap text-sm">{denuncia.relato}</p>
          {(denuncia.links as string[]).length > 0 && (
            <div className="mt-3">
              <div className="text-xs uppercase tracking-wider text-muted-foreground">Links</div>
              <ul className="mt-2 space-y-1 text-sm">
                {(denuncia.links as string[]).map((l, i) => (
                  <li key={i}>
                    <a
                      href={l}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary hover:underline"
                    >
                      {l}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </details>
        <PeticoesDenuncia denunciaId={id} />
      </div>

      {isInternalRole(cargo) && (
        <DocumentosInternos
          denunciaId={id}
          cargo={cargo}
          movimentos={(data?.movimentos ?? []) as Array<{ id: string; especie: string; criado_em: string }>}
        />
      )}

      {/* Oitivas */}
      <div className="surface p-5">
        <div className="flex items-center justify-between">
          <h3 className="font-serif text-lg">
            Oitivas juntadas <span className="font-sans text-sm text-muted-foreground">({oitivas.length})</span>
          </h3>
        </div>
        <ul className="mt-3 space-y-1 text-sm">
          {oitivas.length === 0 && (
            <li className="text-xs text-muted-foreground">Nenhuma oitiva juntada.</li>
          )}
          {oitivas.map((o) => (
            <li
              key={o.id}
              className={`flex items-center justify-between gap-2 rounded-md border border-border/60 p-2 ${
                !o.ativa ? "opacity-50" : ""
              }`}
            >
              <div>
                <div className="font-medium">{o.identificacao}</div>
                <div className="text-xs text-muted-foreground">
                  {o.data ? new Date(o.data).toLocaleDateString("pt-BR") : "sem data"}
                  {!o.ativa && " · desentranhada"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={o.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <ExternalLink className="h-3 w-3" /> Abrir
                </a>
                {o.ativa && (
                  <button
                    onClick={() => mDesentranhar.mutate(o.id)}
                    className="text-xs text-muted-foreground hover:text-destructive"
                  >
                    Desentranhar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* Formulário de ato — painel "Movimentar processo" (estilo eproc) */}
      <div className="surface overflow-hidden">
        <button
          type="button"
          onClick={() => setLancarAberto((v) => !v)}
          aria-expanded={lancarAberto}
          className="flex w-full flex-wrap items-center gap-3 px-5 py-4 text-left transition hover:bg-surface-2/40"
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-primary/40 bg-primary/10 text-primary">
            <ChevronRight className={`h-4 w-4 transition-transform ${lancarAberto ? "rotate-90" : ""}`} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-serif text-lg">Lançar ato</span>
            <span className="block text-xs text-muted-foreground">
              {especieAtual && !lancarAberto
                ? `Rascunho em andamento: ${rotuloAto(especieAtual.v, especieAtual.l)} — clique para continuar`
                : "Movimentar processo · despacho, decisão, certidão, ata ou solução"}
            </span>
          </span>
          <span className="rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
            PRÓXIMO: EVENTO Nº {proximoEventoLabel}
          </span>
        </button>

        {lancarAberto && (
        <div className="grid border-t border-border md:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="space-y-4 border-b border-border bg-background/40 p-3 md:border-b-0 md:border-r">
            <label className="flex items-center gap-2 rounded-md border border-border bg-surface-2 px-2.5 py-2">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={buscaAto}
                onChange={(ev) => setBuscaAto(ev.target.value)}
                placeholder="Buscar tipo de ato…"
                aria-label="Buscar tipo de ato"
                className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </label>
            {GRUPOS_ATO.map((g) => {
              const itens = especiesFiltradas.filter((e) => ATO_INFO[e.v].grupo === g.id);
              if (!itens.length) return null;
              return (
                <div key={g.id}>
                  <div className="px-2 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {g.titulo}
                  </div>
                  <div className="space-y-0.5">
                    {itens.map((e) => {
                      const ativo = especie === e.v;
                      return (
                        <button
                          key={e.v}
                          type="button"
                          aria-pressed={ativo}
                          onClick={() => selecionarEspecie(e.v)}
                          className={`flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-sm transition ${
                            ativo
                              ? "border-primary/50 bg-primary/10 font-semibold text-primary"
                              : "border-transparent hover:bg-surface-2"
                          }`}
                        >
                          <e.icon className="h-4 w-4 shrink-0" aria-hidden />
                          <span className="flex-1">{rotuloAto(e.v, e.l)}</span>
                          <span className="font-mono text-[10px] font-normal text-muted-foreground">
                            {ATO_INFO[e.v].sigla}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {especiesFiltradas.length === 0 && (
              <p className="px-2 text-xs text-muted-foreground">Nenhum tipo de ato encontrado.</p>
            )}
            <p className="px-2 text-[11px] leading-relaxed text-muted-foreground">
              {isApfd ? "APFD" : "Portaria"}, convocação e prorrogação ficam na barra de Ações, no topo do processo.
            </p>
          </aside>

          <div className="min-w-0 space-y-4 p-5">
            {especie === null || !especieAtual ? (
              <div className="grid h-full min-h-[220px] place-items-center rounded-md border border-dashed border-border p-6 text-center">
                <div className="space-y-2">
                  <ScrollText className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
                  <div className="text-sm font-medium">Selecione o tipo de ato</div>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    Escolha à esquerda o ato que será lançado como Evento nº {proximoEventoLabel}. Você poderá partir
                    de um modelo de texto e conferir o PDF antes de lançar.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-semibold uppercase tracking-wider">
                        {rotuloAto(especieAtual.v, especieAtual.l)}
                      </h4>
                      <span className="rounded border border-border px-1.5 py-px font-mono text-[10px] text-muted-foreground">
                        {ATO_INFO[especieAtual.v].sigla}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{ATO_INFO[especieAtual.v].desc}</p>
                  </div>
                  {(modelosDisponiveis.length > 0 || temModeloOficial) && (
                    <label className="flex min-w-[240px] flex-col gap-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Modelo de texto
                      </span>
                      <select
                        value={modeloId}
                        onChange={(ev) => escolherModelo(ev.target.value)}
                        className="rounded-md border border-border bg-surface-2 px-2 py-1.5 text-sm"
                      >
                        <option value="">{modeloId ? "Em branco" : "— Escolha um modelo —"}</option>
                        {temModeloOficial && <option value="oficial">Modelo oficial (pré-preenchido)</option>}
                        {modelosDisponiveis.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.nome}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                <dl className="grid overflow-hidden rounded-md border border-border sm:grid-cols-2 xl:grid-cols-4">
                  {[
                    { k: "Procedimento", v: procedimentoAtual },
                    {
                      k: policiais.length > 1 ? "Denunciados" : "Denunciado",
                      v: policiais.length
                        ? policiais
                            .map((p) => `${(p as { cargo?: string | null }).cargo ? `${(p as { cargo?: string | null }).cargo} ` : ""}${p.nome}`)
                            .join("; ")
                        : "Não identificado",
                    },
                    {
                      k: "Assinante",
                      v: `${perfil?.posto_graduacao ? `${perfil.posto_graduacao} ` : ""}${perfil?.nome ?? "—"}${cargoRotulo ? ` · ${cargoRotulo}` : ""}`,
                    },
                    { k: "Data", v: "Automática ao lançar" },
                  ].map((c) => (
                    <div key={c.k} className="border-b border-border bg-background/40 px-3 py-2 last:border-b-0 sm:[&:nth-child(odd)]:border-r xl:border-b-0 xl:border-r xl:last:border-r-0">
                      <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{c.k}</dt>
                      <dd className="mt-0.5 truncate text-sm font-medium" title={c.v}>
                        {c.v}
                      </dd>
                    </div>
                  ))}
                </dl>

                  {especie === "ipc" ? (
                    <div className="space-y-3">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Unidade
                        </span>
                        <select
                          value={ipcUnidade}
                          onChange={(ev) => setIpcUnidade(ev.target.value)}
                          className="mt-1 w-full rounded-md border border-border bg-surface-2 px-2 py-1.5 text-sm"
                        >
                          <option value="">— selecione —</option>
                          {UNIDADES.map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </div>
                      <IpcCampoAuto label="1º Processo número" valor={(denuncia.numero_procedimento ?? denuncia.numero_protocolo)} />
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          2º Identificação do policial
                        </span>
                        <textarea
                          value={ipcIdent}
                          onChange={(ev) => setIpcIdent(ev.target.value)}
                          rows={2}
                          placeholder="Nome — RG; Nome — RG"
                          className="mt-1 w-full rounded-md border border-border bg-surface-2 px-2 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          3º Relato do fato
                        </span>
                        <div className="mt-1">
                          <RichTextEditor
                            value={teor}
                            onChange={setTeor}
                            placeholder="Descreva o fato. Use a barra acima para formatação."
                            minHeight={160}
                            enableLineHeight
                          />
                        </div>
                      </div>
                    </div>
                  ) : especie === "ata" ? (
                    <div className="space-y-3">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Depoente (quem prestou o depoimento)
                        </span>
                        <input
                          value={ataDepoente}
                          onChange={(ev) => setAtaDepoente(ev.target.value)}
                          placeholder="Nome — qualificação (RG, cargo, unidade)"
                          className="mt-1 w-full rounded-md border border-border bg-surface-2 px-2 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Termo de depoimento
                        </span>
                        <div className="mt-1">
                          <RichTextEditor
                            value={teor}
                            onChange={setTeor}
                            placeholder="Transcreva a ata / termo de depoimento."
                            minHeight={200}
                            enableLineHeight
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <RichTextEditor
                        value={teor}
                        onChange={setTeor}
                        placeholder="Redija o teor do ato. Use a barra acima para formatação."
                        minHeight={160}
                        enableLineHeight
                      />
                      <div>
                        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Provas (imagens)
                        </div>
                        <AtoAnexosUploader
                          denunciaId={id}
                          value={anexos}
                          onChange={setAnexos}
                          disabled={mLancar.isPending}
                        />
                      </div>
                      {especie === "certidao" && (
                        <div>
                          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Documento juntado com a certidão (opcional)
                          </div>
                          {docCertidao ? (
                            <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2/40 px-3 py-2 text-sm">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  docCertidao.tipo === "transcript"
                                    ? "bg-indigo-800/80 text-indigo-100"
                                    : "bg-red-900/70 text-red-100"
                                }`}
                              >
                                {docCertidao.tipo === "transcript" ? "TICKET" : "PDF"}
                              </span>
                              <span className="min-w-0 flex-1 truncate" title={docCertidao.nome}>
                                {docCertidao.nome}
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {resumoDocumento(docCertidao)}
                              </span>
                              <button
                                type="button"
                                onClick={() => setDocCertidao(null)}
                                disabled={mLancar.isPending}
                                aria-label="Tirar o documento"
                                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => docCertidaoRef.current?.click()}
                              disabled={lendoDoc || mLancar.isPending}
                              className="flex w-full items-center justify-center gap-2 rounded-md border-2 border-dashed border-border bg-surface-2/40 px-3 py-3 text-xs text-muted-foreground hover:border-primary/60 hover:text-foreground"
                            >
                              {lendoDoc ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Paperclip className="h-4 w-4" />
                              )}
                              Anexar PDF ou transcript do ticket (.html)
                            </button>
                          )}
                          <input
                            ref={docCertidaoRef}
                            type="file"
                            accept="application/pdf,.pdf,text/html,.html,.htm"
                            hidden
                            onChange={async (ev) => {
                              const f = ev.target.files?.[0];
                              ev.target.value = "";
                              if (!f) return;
                              setLendoDoc(true);
                              try {
                                setDocCertidao(await lerArquivoDocumento(f));
                              } catch (e) {
                                toast.error(e instanceof Error ? e.message : "Arquivo inválido.");
                              } finally {
                                setLendoDoc(false);
                              }
                            }}
                          />
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Fica anexo a esta certidão: no PDF dos autos, o documento vem logo depois dela.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" aria-hidden /> Lance você mesmo ou encaminhe a minuta para uma
                    autoridade assinar.
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={limparFormularioAto}
                      className="rounded-md border border-border px-3 py-2 text-sm hover:bg-surface-2"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={previsualizarAto}
                      disabled={gerandoPrevia || teor.replace(/<[^>]+>/g, "").trim().length < 3}
                      className="inline-flex items-center gap-1.5 rounded-md border border-primary/50 bg-primary/10 px-3 py-2 text-sm font-medium text-primary hover:bg-primary/20 disabled:opacity-50"
                    >
                      <Eye className="h-4 w-4" aria-hidden /> {gerandoPrevia ? "Gerando..." : "Pré-visualizar PDF"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          montarTeorFinal();
                          setEncaminhando(true);
                        } catch (e) {
                          toast.error((e as Error).message);
                        }
                      }}
                      disabled={
                        teor.replace(/<[^>]+>/g, "").trim().length < 3 ||
                        mLancar.isPending ||
                        (especie === "certidao" && !!docCertidao)
                      }
                      title={
                        especie === "certidao" && docCertidao
                          ? "Com documento anexo, lance a certidão você mesmo; para encaminhar, tire o documento e junte-o depois pelo quadro."
                          : "Envia a minuta para uma autoridade revisar e assinar. Você constará como Escrivão."
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/15 px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/25 disabled:opacity-50"
                    >
                      <Send className="h-4 w-4" aria-hidden /> Encaminhar para assinatura
                    </button>
                    <button
                      onClick={() => mLancar.mutate()}
                      disabled={
                        teor.replace(/<[^>]+>/g, "").trim().length < 3 ||
                        (especie === "ata" && ataDepoente.trim().length < 2) ||
                        mLancar.isPending
                      }
                      className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    >
                      {mLancar.isPending ? "Lançando..." : `Lançar evento nº ${proximoEventoLabel}`}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
        )}
      </div>

      {encaminhando && especie && especieAtual && (
        <EncaminharMinutaDialog
          denunciaId={id}
          procedimento={procedimentoAtual}
          rotuloAto={rotuloAto(especieAtual.v, especieAtual.l)}
          conteudo={() => ({
            especie,
            teor: sanitizeAtoHtml(teor),
            dados:
              especie === "ata"
                ? { ataDepoente: ataDepoente.trim() }
                : especie === "ipc"
                  ? { ipcUnidade, ipcIdent: ipcIdent.trim() }
                  : {},
            anexos: anexosDoAto(),
          })}
          onClose={() => setEncaminhando(false)}
          onDone={() => {
            limparFormularioAto();
            setLancarAberto(false);
          }}
        />
      )}

      {previa && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/75 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Pré-visualização do PDF"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) fecharPrevia();
          }}
        >
          <div className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div>
                <div className="text-sm font-semibold">Pré-visualização — Evento nº {proximoEventoLabel}</div>
                <div className="text-xs text-muted-foreground">Nada foi lançado. Feche para continuar editando.</div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => previa.baixar()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-2"
                >
                  <Download className="h-4 w-4" aria-hidden /> Baixar PDF
                </button>
                <button
                  type="button"
                  onClick={fecharPrevia}
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
                >
                  <X className="h-4 w-4" aria-hidden /> Fechar
                </button>
              </div>
            </div>
            <iframe title="Pré-visualização do PDF" src={previa.url} className="min-h-0 w-full flex-1 bg-white" />
          </div>
        </div>
      )}


      {/* Timeline */}
      <div className="surface p-5">
        <h3 className="font-serif text-lg">Linha do tempo</h3>
        <ul className="mt-4 space-y-3">
          {movimentos.length === 0 && (
            <li className="text-xs text-muted-foreground">Nenhum movimento ainda.</li>
          )}
          {/* Numeração de Eventos por procedimento (permanente, por ordem de criação).
              movimentos vem ordenado DESC por criado_em → Evento nº = total - índice. */}

          {movimentos.map((mRaw, idx) => {
            const eventoNo = movimentos.length - idx;
            const eventoLabel = `Evento nº ${String(eventoNo).padStart(2, "0")}`;

            const m = mRaw as typeof mRaw & {
              cancelado_em?: string | null;
              cancelado_por_nome?: string | null;
              cancelado_por_cargo?: string | null;
              motivo_cancelamento?: string | null;
              escrivao_nome?: string | null;
              escrivao_posto?: string | null;
            };
            const escrivaoChip = m.escrivao_nome ? (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-muted-foreground"
                title="Minuta redigida e encaminhada para assinatura"
              >
                <UserRound className="h-3 w-3" aria-hidden />
                Escrivão: {[m.escrivao_posto, m.escrivao_nome].filter(Boolean).join(" ")}
              </span>
            ) : null;
            const isAto =
              m.especie === "despacho" || m.especie === "decisao" || m.especie === "portaria" || m.especie === "mandado" || m.especie === "ata" || m.especie === "certidao" || m.especie === "nota_culpa" || m.especie === "termo_declaracoes" || m.especie === "auto_interrogatorio";
            const isIpc = m.especie === "ipc";
            const isCertidao =
              (m.especie === "evento" &&
                typeof m.teor === "string" &&
                /^\s*Certifico e dou f[ée] que foi interposto recurso administrativo/i.test(m.teor));

            const canceladoEm = m.cancelado_em ?? null;
            const podeCancelar =
              podeExcluir && !canceladoEm && m.especie !== "cancelamento";
            const resumoMov = `${labelEspecie(m.especie as string, (denuncia as { tipo_procedimento?: string | null }).tipo_procedimento)} de ${new Date(
              m.criado_em,
            ).toLocaleString("pt-BR")}`;
            const canceladoBadge = canceladoEm && (
              <span className="rounded-full bg-destructive/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-destructive-foreground">
                Cancelada
              </span>
            );
            const canceladoFooter = canceladoEm && (
              <div className="mt-2 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-[11px] text-destructive-foreground">
                Cancelada em{" "}
                <span className="tabular">
                  {new Date(canceladoEm).toLocaleString("pt-BR")}
                </span>{" "}
                por {m.cancelado_por_nome} · {cargoLabel(m.cancelado_por_cargo as string)}
                {m.motivo_cancelamento && (
                  <>
                    <br />
                    <span className="opacity-90">Justificativa: {m.motivo_cancelamento}</span>
                  </>
                )}
              </div>
            );
            const btnCancelar = podeCancelar && (
              <button
                type="button"
                onClick={() =>
                  setDialog({ kind: "cancelarMov", movimento_id: m.id, resumo: resumoMov })
                }
                aria-label="Cancelar movimentação"
                title="Cancelar movimentação (Corregedor-Geral)"
                className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/40"
              >
                <Trash2 className="h-3.5 w-3.5" /> Cancelar
              </button>
            );
            const btnExcluirSilencioso = podeExcluirMovSilencioso && m.especie !== "cancelamento" && (
              <button
                type="button"
                onClick={() =>
                  setDialog({ kind: "excluirMov", movimento_id: m.id, resumo: resumoMov })
                }
                aria-label="Excluir movimentação permanentemente"
                title="Excluir permanentemente (sem registro)"
                className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-destructive/60 hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/40"
              >
                <Trash2 className="h-3.5 w-3.5" /> Excluir
              </button>
            );
            const numeroOficio =
              m.especie === "evento" && typeof m.teor === "string"
                ? (m.teor.match(/^\s*Expedido o Of[íi]cio nº (CORREGPM \d{3}\/360\/\d{2})/)?.[1] ?? null)
                : null;
            const btnOficio = numeroOficio && (
              <button
                type="button"
                onClick={() => baixarOficio(numeroOficio)}
                disabled={baixandoOficio === numeroOficio}
                className="inline-flex items-center gap-1 rounded-md border border-primary/50 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden /> {baixandoOficio === numeroOficio ? "Gerando..." : "PDF do ofício"}
              </button>
            );
            const numeroTac =
              m.especie === "evento" && typeof m.teor === "string"
                ? (m.teor.match(/^\s*Celebrado o TAC nº (\d{3}\/\d{4})/)?.[1] ?? null)
                : null;
            const btnTac = numeroTac && (dadosTacs?.tacs ?? []).some((t) => t.numero === numeroTac) && (
              <button
                type="button"
                onClick={() => baixarTac(numeroTac)}
                disabled={baixandoTac === numeroTac}
                className="inline-flex items-center gap-1 rounded-md border border-primary/50 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden /> {baixandoTac === numeroTac ? "Gerando..." : "PDF do TAC"}
              </button>
            );
            const btnTextoDiscord = m.especie === "mandado" && !canceladoEm && (
              <button
                type="button"
                onClick={() =>
                  setDialog({
                    kind: "textoDiscord",
                    teor: String(m.teor ?? ""),
                    numeroProtocolo: (denuncia.numero_procedimento ?? denuncia.numero_protocolo),
                    prolatorNome: m.prolator_nome,
                    prolatorCargo: cargoLabelFull(m.prolator_cargo as string),
                  })
                }
                aria-label="Gerar texto formatado para Discord"
                title="Gerar texto formatado para Discord"
                className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <MessageSquare className="h-3.5 w-3.5" /> Texto Discord
              </button>
            );

            if (isAto) {
              return (
                <li key={m.id} className={`flex gap-3 ${canceladoEm ? "opacity-60" : ""}`}>
                  <MovMarker especie={m.especie as string} />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary" title="Número permanente do evento no procedimento">
                        {eventoLabel}
                      </span>
                      <span className="font-medium uppercase tracking-wider">
                        {labelEspecie(m.especie as string, (denuncia as { tipo_procedimento?: string | null }).tipo_procedimento)}
                      </span>

                      {canceladoBadge}
                      {m.interrompe && (
                        <span className="rounded-full bg-destructive/20 px-2 py-0.5 text-destructive-foreground">
                          Interrompe
                        </span>
                      )}
                      {m.prorroga && (
                        <span className="rounded-full bg-primary/20 px-2 py-0.5 text-primary">
                          +30 dias
                        </span>
                      )}
                      {escrivaoChip}
                      <span className="ml-auto text-muted-foreground tabular">
                        {new Date(m.criado_em).toLocaleString("pt-BR")}
                      </span>
                      {btnTextoDiscord}
                      {btnCancelar}
                      {btnExcluirSilencioso}
                    </div>
                    <div className={canceladoEm ? "line-through decoration-destructive/60" : ""}>
                      <TimelineAtoCard
                        movimentoId={m.id}
                        especie={m.especie as "despacho" | "decisao" | "portaria" | "mandado" | "ata" | "certidao" | "nota_culpa" | "termo_declaracoes" | "auto_interrogatorio"}
                        teor={m.teor}
                        quando={m.criado_em}
                        prolator={m.prolator_nome}
                        cargo={m.prolator_cargo as string}
                        procedimento={(denuncia.numero_procedimento ?? denuncia.numero_protocolo)}
                        denunciado={
                          policiais.length
                            ? policiais
                                .map((p) => `${p.nome}${p.rg_funcional ? ` — ${p.rg_funcional}` : ""}`)
                                .join("; ")
                            : "Não identificado"
                        }
                         portariaDados={m.portaria_dados}
                      />
                    </div>
                    {(() => {
                      const raw = (m as unknown as { anexos?: unknown }).anexos;
                      const list = Array.isArray(raw)
                        ? (raw as Array<{ nome: string; path: string }>)
                        : [];
                      return list.length > 0 ? <AtoAnexosLinks anexos={list} /> : null;
                    })()}
                    {canceladoFooter}
                  </div>
                </li>
              );
            }
            if (isIpc) {
              return (
                <li key={m.id} className={`flex gap-3 ${canceladoEm ? "opacity-60" : ""}`}>
                  <MovMarker especie={m.especie as string} />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary" title="Número permanente do evento no procedimento">
                        {eventoLabel}
                      </span>
                      <span className="font-medium uppercase tracking-wider">
                        {labelEspecie(m.especie as string, (denuncia as { tipo_procedimento?: string | null }).tipo_procedimento)}
                      </span>

                      <span className="rounded-full bg-status-investigacao/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-status-investigacao-fg">
                        Decisão final
                      </span>
                      {canceladoBadge}
                      <span
                        className={`rounded-full px-2 py-0.5 ${
                          m.ipc_publicado
                            ? "bg-primary/20 text-primary"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {m.ipc_publicado ? "Público" : "Privado"}
                      </span>
                      {escrivaoChip}
                      <span className="ml-auto text-muted-foreground tabular">
                        {new Date(m.criado_em).toLocaleString("pt-BR")}
                      </span>
                      {btnCancelar}
                      {btnExcluirSilencioso}
                    </div>
                    <div className={canceladoEm ? "line-through decoration-destructive/60" : ""}>
                      <TimelineIpcCard
                        movimentoId={m.id}
                        teor={m.teor}
                        quando={m.criado_em}
                        prolator={m.prolator_nome}
                        cargo={m.prolator_cargo as string}
                        unidade={denuncia.unidade || "—"}
                        procedimento={(denuncia.numero_procedimento ?? denuncia.numero_protocolo)}
                        identificacao={
                          policiais.length
                            ? policiais
                                .map((p) => `${p.nome}${p.rg_funcional ? ` — ${p.rg_funcional}` : ""}`)
                                .join("; ")
                            : "Não identificado"
                        }
                      />
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      {(cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral") && (
                        <button
                          onClick={async () => {
                            const origin =
                              typeof window !== "undefined" ? window.location.origin : "";
                            const link = `${origin}/ipm/${denuncia.id}`;
                            const denunciadosTxt = policiais.length
                              ? policiais.map((p) => p.nome).join(", ")
                              : "Não identificado";
                            const autoridadeNome = (m.prolator_nome || "").toUpperCase();
                            const autoridadeCargo = cargoLabelFull(m.prolator_cargo as string);
                            const msg =
                              `<:PMESP:1307085628730773534> **CORREGEDORIA DA POLÍCIA MILITAR DO ESTADO DE SÃO PAULO**\n\n` +
                              "```RESULTADO DO INQUÉRITO```\n\n" +
                              `> Autos nº ${(denuncia.numero_procedimento ?? denuncia.numero_protocolo)}\n` +
                              `> Denunciado: ${denunciadosTxt}\n\n\n` +
                              `A Corregedoria da Polícia Militar do Estado de São Paulo, no uso de suas atribuições legais e regulamentares torna público o resultado do processo administrativo supramencionado:\n\n` +
                              `**LINK**: ${link}\n\n` +
                              `São Paulo/SP, na data da assinatura digital.\n\n` +
                              "```" + `${autoridadeNome}\n${autoridadeCargo}` + "```";
                            try {
                              await navigator.clipboard.writeText(msg);
                              toast.success("Modelo do Discord copiado.");
                            } catch {
                              toast.error("Não foi possível copiar. Copie manualmente.");
                            }
                          }}
                          className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-surface-2"
                          title="Copiar modelo formatado para o Discord"
                        >
                          Copiar Discord
                        </button>
                      )}
                      <button
                        onClick={() => mPublicar.mutate({ id: m.id, publicado: !m.ipc_publicado })}
                        disabled={mPublicar.isPending}
                        className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-surface-2 disabled:opacity-50"
                      >
                        {m.ipc_publicado ? "Tornar Privado" : "Tornar Público"}
                      </button>
                    </div>
                    {canceladoFooter}
                  </div>
                </li>
              );
            }
            if (isCertidao) {
              return (
                <li key={m.id} className={`flex gap-3 ${canceladoEm ? "opacity-60" : ""}`}>
                  <MovMarker especie={m.especie as string} />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary" title="Número permanente do evento no procedimento">
                        {eventoLabel}
                      </span>
                      <span className="font-medium uppercase tracking-wider">
                        {labelEspecie(m.especie as string, (denuncia as { tipo_procedimento?: string | null }).tipo_procedimento)}
                      </span>
                      {canceladoBadge}
                      <span className="ml-auto text-muted-foreground tabular">
                        {new Date(m.criado_em).toLocaleString("pt-BR")}
                      </span>
                      {btnCancelar}
                      {btnExcluirSilencioso}
                    </div>
                    <div className={canceladoEm ? "line-through decoration-destructive/60" : ""}>
                      <TimelineCertidaoCard
                        movimentoId={m.id}
                        teor={m.teor}
                        quando={m.criado_em}
                        prolator={m.prolator_nome}
                        cargo={(m.prolator_cargo as string) ?? "corregedor_geral"}
                        procedimento={(denuncia.numero_procedimento ?? denuncia.numero_protocolo)}
                        denunciado={
                          policiais.length
                            ? policiais
                                .map((p) => `${p.nome}${p.rg_funcional ? ` — ${p.rg_funcional}` : ""}`)
                                .join("; ")
                            : "Não identificado"
                        }
                      />
                    </div>
                    {canceladoFooter}
                  </div>
                </li>
              );
            }
            return (
              <li key={m.id} className={`flex gap-3 ${canceladoEm ? "opacity-60" : ""}`}>
                <MovMarker especie={m.especie as string} />
                <div className="flex-1 rounded-md border border-border/60 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary" title="Número permanente do evento no procedimento">
                      {eventoLabel}
                    </span>
                    <span className="font-medium uppercase tracking-wider">
                      {labelEspecie(m.especie as string, (denuncia as { tipo_procedimento?: string | null }).tipo_procedimento)}
                    </span>

                    {canceladoBadge}
                    {m.interrompe && (
                      <span className="rounded-full bg-destructive/20 px-2 py-0.5 text-destructive-foreground">
                        Interrompe
                      </span>
                    )}
                    {m.prorroga && (
                      <span className="rounded-full bg-primary/20 px-2 py-0.5 text-primary">
                        +30 dias
                      </span>
                    )}
                    <span className="ml-auto text-muted-foreground tabular">
                      {new Date(m.criado_em).toLocaleString("pt-BR")}
                    </span>
                  </div>
                  <p
                    className={`mt-2 whitespace-pre-wrap text-sm ${
                      canceladoEm ? "line-through decoration-destructive/60" : ""
                    }`}
                  >
                    {m.teor}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      {m.prolator_nome} · {cargoLabel(m.prolator_cargo as string)}
                    </span>
                    <div className="flex items-center gap-2">
                      {btnOficio}
                      {btnTac}
                      {btnCancelar}
                      {btnExcluirSilencioso}
                    </div>
                  </div>
                  {canceladoFooter}
                </div>
              </li>
            );

          })}
        </ul>
      </div>

      {/* Observações */}
      <div className="surface p-5">
        <h3 className="font-serif text-lg">Observações</h3>
        <label className="mt-3 block">
          <span className="text-xs uppercase tracking-wider text-primary">
            Ao denunciante · visível na consulta pública
          </span>
          <textarea
            rows={3}
            value={obsPub ?? ""}
            onChange={(e) => setObsPub(e.target.value)}
            className="input mt-1"
          />
        </label>
        <label className="mt-3 block">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">
            Internas · restritas à Corregedoria
          </span>
          <textarea
            rows={3}
            value={obsInt ?? ""}
            onChange={(e) => setObsInt(e.target.value)}
            className="input mt-1"
          />
        </label>
        <div className="mt-3 flex justify-end">
          <button
            onClick={() => mObs.mutate()}
            disabled={mObs.isPending}
            className="rounded-md border border-border px-4 py-2 text-sm hover:bg-surface-2 disabled:opacity-50"
          >
            Salvar observações
          </button>
      </div>

      {/* Acesso do Ministério Público — apenas SSP / Corregedor-Geral */}
      {(cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor")) && (
        <AcessoMpSection denunciaId={id} />
      )}

      </div>

      {dialog?.kind === "status" && (
        <StatusDialog id={id} statusAtual={status} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "portaria" && (
        <PortariaDialog
          id={id}
           denuncia={denuncia}
          policiais={policiais}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "verAto" && (
        <VerAtoDialog
          movimentoId={dialog.movimentoId}
          especie={dialog.especie}
          teor={dialog.teor}
          quando={dialog.quando}
          prolator={dialog.prolator}
          cargo={dialog.cargo}
          portariaDados={dialog.portariaDados}
          procedimento={(denuncia.numero_procedimento ?? denuncia.numero_protocolo)}
          denunciado={
            policiais.length
              ? policiais
                  .map((p) => `${p.nome}${p.rg_funcional ? ` — ${p.rg_funcional}` : ""}`)
                  .join("; ")
              : "Não identificado"
          }
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "prorrogar" && <ProrrogarDialog id={id} onClose={() => setDialog(null)} />}
      {dialog?.kind === "oitiva" && <OitivaDialog id={id} onClose={() => setDialog(null)} />}
      {dialog?.kind === "intimar" && (
        <IntimarDialog denunciaId={id} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "retificar" && (
        <RetificarDialog
          denunciaId={id}
          policial={dialog.policial}
          podeEditarCargo={podeEditarCargo}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "excluirDenunciado" && (
        <ExcluirDenunciadoDialog
          denunciaId={id}
          policial={dialog.policial}
          ultimo={policiais.length <= 1}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "excluir" && (
        <ExcluirDenunciaDialog
          protocolo={(denuncia.numero_procedimento ?? denuncia.numero_protocolo)}
          pending={mExcluir.isPending}
          erro={mExcluir.error instanceof Error ? mExcluir.error.message : null}
          onConfirm={(protocolo) => mExcluir.mutate(protocolo)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "cancelarMov" && (
        <CancelarMovDialog
          movimentoId={dialog.movimento_id}
          resumo={dialog.resumo}
          denunciaId={id}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "excluirMov" && (
        <ExcluirMovSilenciosoDialog
          movimentoId={dialog.movimento_id}
          resumo={dialog.resumo}
          denunciaId={id}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "convocacao" && (
        <ConvocacaoDialog
          denunciaId={id}
          numeroProtocolo={(denuncia.numero_procedimento ?? denuncia.numero_protocolo)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "textoDiscord" && (
        <TextoDiscordDialog
          teor={dialog.teor}
          numeroProtocolo={dialog.numeroProtocolo}
          prolatorNome={dialog.prolatorNome}
          prolatorCargo={dialog.prolatorCargo}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.kind === "recurso" && (
        <RecursoDialog id={id} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "resultadoRecurso" && (
        <ResultadoRecursoDialog id={id} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "transitoAdmin" && (
        <TransitoAdministrativoDialog id={id} onClose={() => setDialog(null)} />
      )}


      <style>{`.input{background:var(--input);border:1px solid var(--border);border-radius:6px;padding:.55rem .7rem;font-size:.9rem;color:var(--foreground);width:100%}`}</style>
    </div>
     </ExportAtoContext.Provider>
  );
}

/** Linha da "Capa do processo": rótulo à esquerda (fundo escuro) e valor à direita, estilo eproc. */
function CapaLinha({ k, children, ultima = false }: { k: string; children: React.ReactNode; ultima?: boolean }) {
  return (
    <div className={`grid grid-cols-[130px_minmax(0,1fr)] ${ultima ? "" : "border-b border-border"}`}>
      <dt className="bg-background/40 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {k}
      </dt>
      <dd className="px-4 py-2.5">{children}</dd>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-start gap-2">
      <span className="text-xs uppercase tracking-wider text-muted-foreground">{k}</span>
      <div>{children}</div>
    </div>
  );
}

function IpcCampoAuto({ label, valor }: { label: string; valor: string }) {
  return (
    <div className="rounded-md border border-border/60 bg-surface-2 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 whitespace-pre-wrap text-sm">{valor}</div>
    </div>
  );
}

function extrairDepoenteAta(teor: string): { depoente: string | null; corpo: string } {
  const m = teor.match(/^\s*<p>\s*<strong>\s*DEPOENTE:\s*<\/strong>\s*([\s\S]*?)<\/p>([\s\S]*)$/i);
  if (m) return { depoente: m[1].trim(), corpo: m[2].trim() };
  return { depoente: null, corpo: teor };
}

function labelEspecie(e: string, tipo?: string | null): string {
  if (e === "nota_culpa") return "Nota de Culpa";
  if (e === "termo_declaracoes") return "Termo de Declarações";
  if (e === "auto_interrogatorio") return "Auto de Qualificação de Interrogatório";
  if (tipo === "apfd" && e === "ipc") return "Solução";
  if (tipo === "apfd" && e === "portaria") return "Auto de Prisão em Flagrante Delito";
  return e === "despacho"
    ? "Despacho"
    : e === "decisao"
      ? "Decisão"
      : e === "ipc"
        ? "IPM"
        : e === "ata"
          ? "Ata"
          : e === "retificacao"
          ? "Retificação"
          : e === "portaria"
            ? "Portaria Inaugural"
            : e === "mandado"
              ? "Mandado"
              : "Status";
}

// Reconhece referências a artigos do Manual — incluindo incisos, parágrafos e
// citações combinadas ("arts. X e Y", "art. X c/c Y") — e transforma cada
// artigo citado em link para a âncora correspondente na aba Manual.
const ART_MAIN_SRC =
  "(art(?:s|igo|igos)?\\.?)\\s*(\\d+)([ºo°]?)((?:\\s*,\\s*(?:(?:inciso[s]?\\s+)?[IVXLCDM]+(?:\\s*(?:e|,)\\s*[IVXLCDM]+)*|§\\s*\\d+[ºo°]?|parágrafo\\s+único))*)(?:\\s+e\\s+seguintes)?";
const ART_CONN_RE = /^(\s+(?:e|c\/c)\s+)(\d+)([ºo°]?)/i;

const artLinkClass =
  "text-primary underline decoration-dotted underline-offset-2 hover:decoration-solid";

function renderTeorComLinks(teor: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const RE = new RegExp(ART_MAIN_SRC, "gi");
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  const mkLink = (label: string, num: string) => (
    <a
      key={key++}
      href={`/documentos?open=manual#art-${num}`}
      target="_blank"
      rel="noreferrer"
      className={artLinkClass}
    >
      {label}
    </a>
  );
  while ((m = RE.exec(teor)) !== null) {
    if (m.index > last) parts.push(teor.slice(last, m.index));
    parts.push(mkLink(m[0], m[2]));
    last = m.index + m[0].length;
    let cm = ART_CONN_RE.exec(teor.slice(last));
    while (cm) {
      parts.push(cm[1]);
      parts.push(mkLink(cm[2] + (cm[3] ?? ""), cm[2]));
      last += cm[0].length;
      RE.lastIndex = last;
      cm = ART_CONN_RE.exec(teor.slice(last));
    }
  }
  if (last < teor.length) parts.push(teor.slice(last));
  return parts;
}

// Mesmo destaque/link aplicado a um HTML já sanitizado, sem tocar em tags.
function linkifyArticlesHtml(html: string): string {
  const MAIN = new RegExp(ART_MAIN_SRC + "(?![^<]*>)", "gi");
  const anchor = (label: string, num: string) =>
    `<a href="/documentos?open=manual#art-${num}" target="_blank" rel="noreferrer" class="${artLinkClass}">${label}</a>`;
  let out = html.replace(MAIN, (match, _p1, num) => anchor(match, num));
  const CONN = /(<\/a>)(\s+(?:e|c\/c)\s+)(\d+)([ºo°]?)(?![^<]*>)/gi;
  let prev = "";
  while (prev !== out) {
    prev = out;
    out = out.replace(CONN, (_all, close, sep, num, suf) =>
      `${close}${sep}${anchor(`${num}${suf ?? ""}`, num)}`,
    );
  }
  return out;
}

function cargoLabel(c: string): string {
  return c === "ssp"
    ? "SSP"
    : c === "corregedor_geral"
      ? "Corregedor-Geral"
      : c === "corregedor_supervisor"
      ? "Corregedor Supervisor": (c === "subcorregedor_geral" || c === "corregedor_supervisor")
      ? "Subcorregedor-Geral"
      : "Corregedor";
}

function MovMarker({ especie }: { especie: string }) {
  const style: Record<string, string> = {
    despacho: "bg-status-analise text-status-analise-fg",
    decisao: "bg-destructive text-destructive-foreground",
    ipc: "bg-status-investigacao text-status-investigacao-fg",
    ata: "bg-sky-600 text-white",
    status: "bg-status-aguardando text-status-aguardando-fg",
    retificacao: "bg-status-aguardando text-status-aguardando-fg",
    portaria: "bg-primary text-primary-foreground",
    certidao: "bg-emerald-600 text-white",
    evento: "bg-amber-500 text-black",
    cancelamento: "bg-muted text-muted-foreground",
  };
  const Icon =
    especie === "decisao"
      ? Scale
      : especie === "ipc"
        ? Gavel
        : especie === "ata"
          ? Mic
          : especie === "retificacao"
            ? Pencil
            : especie === "portaria"
              ? Stamp
              : especie === "certidao"
                ? ShieldCheck
                : especie === "evento"
                  ? Bell
                  : FileText;

  return (
    <div className={`grid h-8 w-8 flex-shrink-0 place-items-center rounded-full ${style[especie] ?? "bg-surface-2 text-foreground"}`}>
      <Icon className="h-4 w-4" />
    </div>
  );
}

function Modal({
  title,
  children,
  onClose,
  size = "md",
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  size?: "md" | "lg" | "xl" | "2xl" | "3xl";
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const maxW = {
    md: "max-w-lg",
    lg: "max-w-2xl",
    xl: "max-w-3xl",
    "2xl": "max-w-4xl",
    "3xl": "max-w-5xl",
  }[size];
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <div className={`surface w-full ${maxW} flex max-h-[90vh] flex-col p-5`}>
        <div className="mb-3 flex shrink-0 items-center justify-between">
          <h3 className="font-serif text-lg">{title}</h3>
          <button onClick={onClose} className="rounded-md p-1 hover:bg-surface-2">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">{children}</div>
      </div>
      <style>{`.input{background:var(--input);border:1px solid var(--border);border-radius:6px;padding:.55rem .7rem;font-size:.9rem;color:var(--foreground);width:100%}`}</style>
    </div>
  );
}

function StatusDialog({
  id,
  statusAtual,
  onClose,
}: {
  id: string;
  statusAtual: DenunciaStatus;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(alterarStatus);
  const [novoStatus, setNovoStatus] = useState<DenunciaStatus | "">("");
  const m = useMutation({
    mutationFn: () =>
      fn({ data: { denuncia_id: id, novo_status: novoStatus as DenunciaStatus } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", id] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      onClose();
    },
  });
  return (
    <Modal title="Movimentar status" onClose={onClose}>
      <label className="grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">Novo status</span>
        <select
          value={novoStatus}
          onChange={(e) => setNovoStatus(e.target.value as DenunciaStatus)}
          className="input rounded-md transition-colors"
        >
          <option value="">Selecionar...</option>
          {STATUS_LIST_MANUAL.map((s) => (
            <option key={s} value={s} disabled={s === statusAtual}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm transition-colors hover:bg-surface-2">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={!novoStatus || m.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity disabled:opacity-50"
        >
          Confirmar
        </button>
      </div>
    </Modal>
  );
}

function RecursoDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const fn = useServerFn(registrarRecurso);
  const CERTIDAO_PADRAO =
    "Certifico e dou fé que foi interposto recurso administrativo dentro do prazo legal.";
  const [link, setLink] = useState("");
  const m = useMutation({
    mutationFn: () =>
      fn({ data: { denuncia_id: id, certificacao: CERTIDAO_PADRAO, recurso_link: link || null } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", id] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      onClose();
    },
  });
  return (
    <Modal title="Registrar recurso administrativo" onClose={onClose}>
      <p className="text-xs text-muted-foreground">
        Ao confirmar, o decurso automático é interrompido, o procedimento retorna
        para "Em análise" e a certidão abaixo é juntada aos autos.
      </p>
      <div className="mt-3 rounded-md border border-border/60 bg-muted/30 p-3 text-sm italic text-foreground">
        “{CERTIDAO_PADRAO}”
      </div>
      <label className="mt-3 grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">
          Link / referência do recurso juntado (opcional)
        </span>
        <input
          className="input"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://... ou nº do documento anexado"
        />
      </label>
      {m.error instanceof Error && (
        <p className="mt-2 text-xs text-destructive">{m.error.message}</p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={m.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {m.isPending ? "Registrando..." : "Registrar recurso"}
        </button>
      </div>
    </Modal>
  );
}

function TransitoAdministrativoDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const fn = useServerFn(certificarTransitoAdministrativo);
  const m = useMutation({
    mutationFn: () => fn({ data: { denuncia_id: id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", id] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      onClose();
    },
  });
  return (
    <Modal title="Certificar trânsito em julgado administrativo" onClose={onClose}>
      <p className="text-xs text-muted-foreground">
        Utilize esta opção quando o IPM foi publicado sem aplicação de sanção
        administrativa e, portanto, não é cabível recurso. Ao confirmar, uma
        certidão de trânsito em julgado administrativo será juntada aos autos e
        o procedimento será encerrado (Trânsito em Julgado), sem aguardar o
        decurso do prazo recursal.
      </p>
      {m.error instanceof Error && (
        <p className="mt-3 text-xs text-destructive">{m.error.message}</p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={m.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {m.isPending ? "Certificando..." : "Certificar trânsito"}
        </button>
      </div>
    </Modal>
  );
}

type ResultadoRecurso = "provido" | "parcialmente_provido" | "indeferido" | "nao_conhecido";
const RESULTADO_LABELS: Record<ResultadoRecurso, string> = {
  provido: "Provido",
  parcialmente_provido: "Parcialmente provido",
  indeferido: "Indeferido",
  nao_conhecido: "Não conhecido",
};

function ResultadoRecursoDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const fn = useServerFn(certificarResultadoRecurso);
  const [resultado, setResultado] = useState<ResultadoRecurso | "">("");
  const m = useMutation({
    mutationFn: () =>
      fn({ data: { denuncia_id: id, resultado: resultado as ResultadoRecurso } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", id] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      onClose();
    },
  });
  const encerra = resultado === "indeferido" || resultado === "nao_conhecido";
  return (
    <Modal title="Certificar resultado do recurso" onClose={onClose}>
      <p className="text-xs text-muted-foreground">
        Uma certidão será juntada aos autos com o resultado do julgamento do recurso administrativo.
        Se Indeferido ou Não conhecido, o procedimento é arquivado automaticamente.
      </p>
      <div className="mt-3 grid gap-2">
        {(Object.keys(RESULTADO_LABELS) as ResultadoRecurso[]).map((r) => (
          <label
            key={r}
            className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${
              resultado === r ? "border-primary bg-primary/10" : "border-border hover:bg-surface-2"
            }`}
          >
            <input
              type="radio"
              name="resultado"
              value={r}
              checked={resultado === r}
              onChange={() => setResultado(r)}
            />
            <span>{RESULTADO_LABELS[r]}</span>
            {(r === "indeferido" || r === "nao_conhecido") && (
              <span className="ml-auto text-[10px] uppercase tracking-wider text-muted-foreground">
                encerra o processo
              </span>
            )}
          </label>
        ))}
      </div>
      {encerra && (
        <p className="mt-3 text-xs text-amber-300">
          Ao confirmar, o procedimento será movido para Concluídas.
        </p>
      )}
      {m.error instanceof Error && (
        <p className="mt-2 text-xs text-destructive">{m.error.message}</p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={m.isPending || !resultado}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {m.isPending ? "Certificando..." : "Certificar"}
        </button>
      </div>
    </Modal>
  );
}

function cargoLabelFull(c: string | null | undefined): string {
  if (!c) return "";
  return c === "ssp"
    ? "SSP"
    : c === "corregedor_geral"
      ? "Corregedor-Geral"
      : c === "corregedor_supervisor"
      ? "Corregedor Supervisor": (c === "subcorregedor_geral" || c === "corregedor_supervisor")
      ? "Subcorregedor-Geral"
      : "Corregedor";
}

const PROVIDENCIAS_PADRAO = `I - Juntar aos autos a apuração preliminar;
II - Deliberar a Cúpula da Corregedoria pela existência de elementos de justa causa da presente denúncia, caso necessário;
III - A seguir, tornem os autos conclusos.`;

type DenunciadoPortaria = {
  nome: string;
  matricula: string;
  cargo: string;
  artigos: string;
};

function montarModeloPortaria(params: {
  cargoProlator: string;
  nomeProlator: string;
  matriculaProlator: string;
  denunciados: DenunciadoPortaria[];
  providencias: string;
}): string {
  const preamblePrefix = `A Corregedoria da Polícia Militar do Estado de São Paulo, por intermédio do ${params.cargoProlator}, ${params.nomeProlator}, ${params.matriculaProlator}, com fundamento nos arts. 78, inciso I c/c 79 do Manual de Procedimentos, instaura o presente PROCESSO ADMINISTRATIVO DISCIPLINAR`;
  const providencias = params.providencias.trim() || PROVIDENCIAS_PADRAO;
  const dataFmt = new Date().toLocaleDateString("pt-BR");
  const fecho = `\n\nCumpra-se.\n\nDatado e assinado digitalmente em ${dataFmt}.`;

  const dens = params.denunciados.length > 0
    ? params.denunciados
    : [{ nome: "[NOME_DENUNCIADO]", matricula: "matrícula não informada", cargo: "", artigos: "" }];

  if (dens.length === 1) {
    const d = dens[0];
    const cargoDen = d.cargo.trim() || "[CARGO_DENUNCIADO]";
    const artigos = d.artigos.trim() || "[ARTIGOS_ENQUADRADOS]";
    return `${preamblePrefix} com a finalidade de apurar a conduta do policial militar ${d.nome}, ${d.matricula || "matrícula não informada"}, ${cargoDen}, em face do suposto cometimento da(s) infração(ões) administrativa(s) relatada(s).

Com efeito, a partir dos fatos constantes da presente denúncia, os comportamentos supramencionados configuram, em tese, infração aos dispositivos ${artigos}.

Pelo exposto, para que o denunciado venha se defender das imputações acima descritas segundo os princípios do contraditório e da ampla defesa, de acordo com o rito estabelecido nos arts. 80 e seguintes, deverá a CORREGEPOL, logo após esta Portaria, tomar as seguintes providências:

${providencias}${fecho}`;
  }

  const blocos = dens
    .map((d) => {
      const cargoDen = d.cargo.trim() || "[CARGO_DENUNCIADO]";
      const artigos = d.artigos.trim() || "[ARTIGOS_ENQUADRADOS]";
      return `Quanto ao policial civil ${d.nome}, ${d.matricula || "matrícula não informada"}, ${cargoDen}, imputa-se-lhe, em tese, a infração aos dispositivos ${artigos}.`;
    })
    .join("\n\n");

  return `${preamblePrefix} com a finalidade de apurar a conduta dos policiais civis a seguir identificados, em face do suposto cometimento das infrações administrativas relatadas:

${blocos}

Pelo exposto, para que os denunciados venham se defender das imputações acima descritas segundo os princípios do contraditório e da ampla defesa, de acordo com o rito estabelecido nos arts. 80 e seguintes, deverá a CORREGEPOL, logo após esta Portaria, tomar as seguintes providências:

${providencias}${fecho}`;
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="grid gap-1 text-xs"><span className="text-muted-foreground">{label}</span><input className="input" value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

function RepeatableFields({ label, values, onChange }: { label: string; values: string[]; onChange: (values: string[]) => void }) {
  return <div className="grid gap-2 text-xs md:col-span-2"><span className="text-muted-foreground">{label}</span>{values.map((value, index) => <div key={index} className="flex gap-2"><input className="input" value={value} onChange={(event) => onChange(values.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} />{values.length > 1 && <button type="button" onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))} className="rounded-md border border-border px-2" aria-label={`Remover item de ${label}`}><X className="h-4 w-4" /></button>}</div>)}<button type="button" onClick={() => onChange([...values, ""])} className="inline-flex w-fit items-center gap-1 rounded-md border border-border px-3 py-1.5"><Plus className="h-3.5 w-3.5" /> Adicionar item</button></div>;
}

function PortariaDialog({
  id,
  denuncia,
  policiais,
  onClose,
}: {
  id: string;
  denuncia: {
    numero_protocolo: string;
    numero_procedimento?: string | null;
    tipo_procedimento?: "ipm" | "sindicancia" | "apfd" | null;
    ocorrencia_tipo: string | null;
    ocorrencia_data: string | null;
    ocorrencia_local: string | null;
  };
  policiais: Array<{ id: string; nome: string; rg_funcional: string | null; unidade: string | null; cargo?: string | null }>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(lavrarPortaria);
  const sessionFn = useServerFn(getSessionInfo);
  const { data: session } = useQuery({ queryKey: ["session-info"], queryFn: () => sessionFn() });

  const formatarData = (valor?: string | null) => valor
    ? new Date(`${valor.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" })
    : "";
  const tipoProcedimento: "ipm" | "sindicancia" | "apfd" =
    denuncia.tipo_procedimento === "sindicancia" ? "sindicancia" : denuncia.tipo_procedimento === "apfd" ? "apfd" : "ipm";
  const prefixoNumero = tipoProcedimento === "sindicancia" ? "SINDPM" : tipoProcedimento === "apfd" ? "APFD" : "IPM";
  const isApfdDoc = tipoProcedimento === "apfd";
  const [ipmNumero, setIpmNumero] = useState(
    (denuncia.numero_procedimento ?? "").replace(/^(IPM|SINDPM|APFD)\s*nº\s*/i, ""),
  );
  const [dataInstauracao, setDataInstauracao] = useState(formatarData(new Date().toISOString()));
  const [dataFato, setDataFato] = useState(formatarData(denuncia.ocorrencia_data));
  const [encarregado, setEncarregado] = useState("");
  const [municipio, setMunicipio] = useState("São Paulo/SP");
  const [naturezas, setNaturezas] = useState<string[]>([denuncia.ocorrencia_tipo ?? ""]);
  const [indiciados, setIndiciados] = useState<string[]>(
    policiais.length ? policiais.map((p) => [p.cargo, p.rg_funcional, p.nome].filter(Boolean).join(" ")) : [""],
  );
  const [localFatos, setLocalFatos] = useState(denuncia.ocorrencia_local ?? "");
  const [corpo, setCorpo] = useState("");
  const [signatarioNome, setSignatarioNome] = useState("");
  const [signatarioPosto, setSignatarioPosto] = useState("");

  useEffect(() => {
    if (!session?.profile) return;
    const profile = session.profile as { nome?: string; matricula?: string | null; patente?: string | null };
    setSignatarioNome((atual) => atual || profile.nome || "");
    setSignatarioPosto((atual) => atual || profile.patente || cargoLabelFull(session.cargo));
    setEncarregado((atual) => atual || [profile.patente, profile.matricula, profile.nome].filter(Boolean).join(" "));
  }, [session]);

  const localData = `São Paulo/SP, ${new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" })}.`;
  const dados = {
    ipmNumero, tipoProcedimento, dataInstauracao, dataFato, encarregado, municipioInstauracao: municipio,
    naturezas: naturezas.map((v) => v.trim()).filter(Boolean),
    indiciados: indiciados.map((v) => v.trim()).filter(Boolean),
    localFatos, corpo: sanitizeAtoHtml(corpo), localData, signatarioNome, signatarioPosto,
  };

  const m = useMutation({
    mutationFn: () => fn({ data: { denuncia_id: id, dados } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", id] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      onClose();
    },
  });
  const [encaminhando, setEncaminhando] = useState(false);
  const podeEnviar =
    corpo.replace(/<[^>]+>/g, "").trim().length >= 50 && dados.naturezas.length > 0 && dados.indiciados.length > 0;

  return (
    <Modal title={isApfdDoc ? "Auto de Prisão em Flagrante Delito" : "Portaria Inaugural"} onClose={onClose} size="3xl">
      <div className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs">
        Ao confirmar, {isApfdDoc ? "o APFD é lançado" : "a portaria é lançada"} na linha do tempo, a data de instauração é
        preenchida e <strong>começa o contador de prescrição</strong> (15 dias a partir de agora).
      </div>

      <div className="grid gap-3 rounded-md border border-border/60 p-3 md:grid-cols-2">
        <Field label={`${prefixoNumero} Nº`} value={ipmNumero} onChange={setIpmNumero} />
        <Field label="Data de instauração" value={dataInstauracao} onChange={setDataInstauracao} />
        <Field label="Data do fato" value={dataFato} onChange={setDataFato} />
        <Field label="Encarregado" value={encarregado} onChange={setEncarregado} />
        <Field label="Município de instauração" value={municipio} onChange={setMunicipio} />
        <Field label="Local dos fatos" value={localFatos} onChange={setLocalFatos} />
        <RepeatableFields label="Naturezas" values={naturezas} onChange={setNaturezas} />
        <RepeatableFields label="Policiais militares indiciados" values={indiciados} onChange={setIndiciados} />
        <Field label="Nome do signatário" value={signatarioNome} onChange={setSignatarioNome} />
        <Field label="Posto do signatário" value={signatarioPosto} onChange={setSignatarioPosto} />
      </div>

      <div className="mt-3 grid gap-1">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">
          Corpo da portaria (editável — formatação disponível)
        </span>
        <RichTextEditor
          value={corpo}
          onChange={setCorpo}
          placeholder="Digite os parágrafos numerados da Portaria."
          minHeight={200}
        />
      </div>

      {m.isError && (
        <div className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive-foreground">
          {(m.error as Error)?.message || "Não foi possível lavrar a portaria."}
        </div>
      )}

      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => setEncaminhando(true)}
          disabled={!podeEnviar || m.isPending}
          title="A autoridade que assinar consta como signatária; você consta como Escrivão."
          className="inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/15 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/25 disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden /> Encaminhar para assinatura
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={!podeEnviar || m.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {m.isPending ? "Lavrando..." : isApfdDoc ? "Confirmar e lavrar APFD" : "Confirmar e lavrar portaria"}
        </button>
      </div>
      {encaminhando && (
        <EncaminharMinutaDialog
          denunciaId={id}
          procedimento={denuncia.numero_procedimento ?? denuncia.numero_protocolo}
          rotuloAto={isApfdDoc ? "Auto de Prisão em Flagrante Delito" : "Portaria"}
          conteudo={() => ({
            especie: "portaria",
            teor: dados.corpo,
            dados: { ...dados, signatarioNome: "", signatarioPosto: "", localData: "" },
            anexos: [],
          })}
          onClose={() => setEncaminhando(false)}
          onDone={onClose}
        />
      )}
    </Modal>
  );
}


const ATO_ASSUNTO: Record<"despacho" | "decisao" | "portaria" | "mandado" | "ata" | "certidao" | "nota_culpa" | "termo_declaracoes" | "auto_interrogatorio", string> = {
  despacho: "Despacho",
  decisao: "Decisão",
  portaria: "Portaria Inaugural",
  mandado: "Mandado de Citação",
  ata: "Termo de Depoimento",
  certidao: "Certidão",
  nota_culpa: "Nota de Culpa",
  termo_declaracoes: "Termo de Declarações",
  auto_interrogatorio: "Auto de Qualificação de Interrogatório",
};

const ATO_TIPO: Record<"despacho" | "decisao" | "portaria" | "mandado" | "ata" | "certidao" | "nota_culpa" | "termo_declaracoes" | "auto_interrogatorio", "DESPACHO" | "DECISÃO" | "PORTARIA" | "MANDADO" | "TERMO DE DEPOIMENTO" | "CERTIDÃO" | "NOTA DE CULPA" | "TERMO DE DECLARAÇÕES" | "AUTO DE QUALIFICAÇÃO DE INTERROGATÓRIO"> = {
  despacho: "DESPACHO",
  decisao: "DECISÃO",
  portaria: "PORTARIA",
  mandado: "MANDADO",
  ata: "TERMO DE DEPOIMENTO",
  certidao: "CERTIDÃO",
  nota_culpa: "NOTA DE CULPA",
  termo_declaracoes: "TERMO DE DECLARAÇÕES",
  auto_interrogatorio: "AUTO DE QUALIFICAÇÃO DE INTERROGATÓRIO",
};

const ATO_MARKER: Record<"despacho" | "decisao" | "portaria" | "mandado" | "ata" | "certidao" | "nota_culpa" | "termo_declaracoes" | "auto_interrogatorio", string> = {
  despacho: "bg-status-analise",
  decisao: "bg-destructive",
  portaria: "bg-primary",
  mandado: "bg-primary",
  ata: "bg-sky-600",
  certidao: "bg-emerald-600",
  nota_culpa: "bg-destructive",
  termo_declaracoes: "bg-sky-600",
  auto_interrogatorio: "bg-sky-600",
};

/**
 * Renderiza o corpo do ato: HTML sanitizado quando salvo como rich text,
 * ou texto plano (com links, se portaria) para registros legados.
 */
function renderAtoBody(_especie: "despacho" | "decisao" | "portaria" | "mandado" | "ata" | "certidao" | "nota_culpa" | "termo_declaracoes" | "auto_interrogatorio", teor: string, pdf = false): React.ReactNode {
  if (isHtmlAto(teor)) {
    return (
      <div
        className={pdf ? "ato-body-pdf" : "ato-body"}
        dangerouslySetInnerHTML={{ __html: linkifyArticlesHtml(sanitizeAtoHtml(teor)) }}
      />
    );
  }
  return <div className="whitespace-pre-wrap">{renderTeorComLinks(teor)}</div>;
}

function TimelineAtoCard({
  movimentoId,
  especie,
  teor,
  quando,
  prolator,
  cargo,
  procedimento,
  denunciado,
  portariaDados,
}: {
  movimentoId?: string;
  especie: "despacho" | "decisao" | "portaria" | "mandado" | "ata" | "certidao" | "nota_culpa" | "termo_declaracoes" | "auto_interrogatorio";
  teor: string;
  quando: string;
  prolator: string;
  cargo: string;
  procedimento: string;
  denunciado: string;
  portariaDados?: unknown;
}) {
  const pdfRef = useDocumentRef();
  const [gerando, setGerando] = useState(false);
  const assunto = ATO_ASSUNTO[especie];
  const portariaEstruturada = especie === "portaria" && isPortariaDados(portariaDados) ? portariaDados : null;

  const exportarAto = useExportarAto();

  async function exportarPdf() {
    if (exportarAto && movimentoId) {
      setGerando(true);
      try {
        await exportarAto(movimentoId);
      } catch (e) {
        toast.error((e as Error)?.message || "Falha ao gerar o PDF.");
      } finally {
        setGerando(false);
      }
      return;
    }
    if (!pdfRef.current) return;
    setGerando(true);
    try {
      const fname = `${assunto.replace(/\s+/g, "_")}_${procedimento.replace(/[^\w-]/g, "_")}.pdf`;
      if (portariaEstruturada) await exportPortariaToPdf(pdfRef.current, fname);
      else await exportDocumentToPdf(pdfRef.current, fname);
    } finally {
      setGerando(false);
    }
  }

  return (
    <div className="space-y-2">
      {portariaEstruturada ? <>
        <PortariaTemplate dados={portariaEstruturada} variant="screen" />
        <div className="pointer-events-none fixed left-[-10000px] top-0" aria-hidden>
          <PortariaTemplate ref={pdfRef} dados={portariaEstruturada} variant="pdf" />
        </div>
      </> : <>
      {/* Exibição integrada ao sistema (tema escuro) */}
      <DocumentTemplate
        variant="screen"
        procedimento={procedimento}
        denunciado={denunciado}
        tipo={ATO_TIPO[especie]}
        prolatorNome={prolator}
        prolatorCargo={cargoLabelFull(cargo)}
        data={quando}
        markerClass={ATO_MARKER[especie]}
      >
        {renderAtoBody(especie, teor)}
      </DocumentTemplate>

      {/* Versão para PDF, fora da tela, sem alterar o layout */}
      <div className="pointer-events-none fixed left-[-10000px] top-0" aria-hidden>
        <DocumentTemplate
          ref={pdfRef}
          variant="pdf"
          procedimento={procedimento}
          denunciado={denunciado}
          assunto={assunto}
          prolatorNome={prolator}
          prolatorCargo={cargoLabelFull(cargo)}
          data={quando}
          markerClass={ATO_MARKER[especie]}
        >
          {renderAtoBody(especie, teor, true)}
        </DocumentTemplate>
      </div>
      </>}

      <div className="flex justify-end">
        <button
          onClick={exportarPdf}
          disabled={gerando}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" /> {gerando ? "Gerando..." : "Exportar PDF"}
        </button>
      </div>
    </div>
  );
}

function TimelineCertidaoCard({
  movimentoId,
  teor,
  quando,
  prolator,
  cargo,
  procedimento,
  denunciado,
}: {
  movimentoId?: string;
  teor: string;
  quando: string;
  prolator: string;
  cargo: string;
  procedimento: string;
  denunciado: string;
}) {
  const pdfRef = useDocumentRef();
  const [gerando, setGerando] = useState(false);

  const exportarAto = useExportarAto();

  async function exportarPdf() {
    if (exportarAto && movimentoId) {
      setGerando(true);
      try {
        await exportarAto(movimentoId);
      } catch (e) {
        toast.error((e as Error)?.message || "Falha ao gerar o PDF.");
      } finally {
        setGerando(false);
      }
      return;
    }
    if (!pdfRef.current) return;
    setGerando(true);
    try {
      const fname = `Certidao_${procedimento.replace(/[^\w-]/g, "_")}.pdf`;
      await exportDocumentToPdf(pdfRef.current, fname);
    } finally {
      setGerando(false);
    }
  }

  const body = <div className="whitespace-pre-wrap">{renderTeorComLinks(teor)}</div>;

  return (
    <div className="space-y-2">
      <DocumentTemplate
        variant="screen"
        procedimento={procedimento}
        denunciado={denunciado}
        tipo="CERTIDÃO"
        prolatorNome={prolator}
        prolatorCargo={cargoLabelFull(cargo)}
        data={quando}
        markerClass="bg-emerald-600"
      >
        {body}
      </DocumentTemplate>

      <div className="pointer-events-none fixed left-[-10000px] top-0" aria-hidden>
        <DocumentTemplate
          ref={pdfRef}
          variant="pdf"
          procedimento={procedimento}
          denunciado={denunciado}
          assunto="Certidão"
          prolatorNome={prolator}
          prolatorCargo={cargoLabelFull(cargo)}
          data={quando}
          markerClass="bg-emerald-600"
        >
          <div className="whitespace-pre-wrap">{renderTeorComLinks(teor)}</div>
        </DocumentTemplate>
      </div>

      <div className="flex justify-end">
        <button
          onClick={exportarPdf}
          disabled={gerando}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" /> {gerando ? "Gerando..." : "Exportar PDF"}
        </button>
      </div>
    </div>
  );
}


/**
 * Extrai a seção do RELATO DOS FATOS do teor estruturado do IPM
 * (produzido por montarTeorIpc). Preserva HTML se houver.
 */
function extrairRelatoIpc(teor: string): string {
  const m = teor.match(/\|\s*3º\s+RELATO\s+DO\s+FATO\s*:\s*\n([\s\S]*?)(?:\n\s*\n\|\s*4º|$)/i);
  if (m) return m[1].trim();
  return teor;
}

function TimelineIpcCard({
  movimentoId,
  teor,
  quando,
  prolator,
  cargo,
  unidade,
  procedimento,
  identificacao,
}: {
  movimentoId?: string;
  teor: string;
  quando: string;
  prolator: string;
  cargo: string;
  unidade: string;
  procedimento: string;
  identificacao: string;
}) {
  const pdfRef = useDocumentRef();
  const [gerando, setGerando] = useState(false);
  const relato = extrairRelatoIpc(teor);

  const relatoParas = relato.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const relatoNode = isHtmlAto(relato) ? (
    <div
      className="ato-body"
      dangerouslySetInnerHTML={{ __html: linkifyArticlesHtml(sanitizeAtoHtml(relato)) }}
    />
  ) : (
    <div className="ato-body">
      {relatoParas.map((p, i) => (
        <p key={i} className="whitespace-pre-wrap">{renderTeorComLinks(p)}</p>
      ))}
    </div>
  );
  const relatoNodePdf = isHtmlAto(relato) ? (
    <div
      className="ato-body-pdf"
      dangerouslySetInnerHTML={{ __html: linkifyArticlesHtml(sanitizeAtoHtml(relato)) }}
    />
  ) : (
    <div className="ato-body-pdf">
      {relatoParas.map((p, i) => (
        <p key={i} className="whitespace-pre-wrap">{renderTeorComLinks(p)}</p>
      ))}
    </div>
  );

  const camposBase = [
    { label: "Unidade", valor: unidade },
    { label: "Processo Nº", valor: procedimento },
    { label: "Identificação do policial", valor: identificacao },
  ];

  const exportarAto = useExportarAto();

  async function exportarPdf() {
    if (exportarAto && movimentoId) {
      setGerando(true);
      try {
        await exportarAto(movimentoId);
      } catch (e) {
        toast.error((e as Error)?.message || "Falha ao gerar o PDF.");
      } finally {
        setGerando(false);
      }
      return;
    }
    if (!pdfRef.current) return;
    setGerando(true);
    try {
      const fname = `IPM_${procedimento.replace(/[^\w-]/g, "_")}.pdf`;
      await exportDocumentToPdf(pdfRef.current, fname);
    } finally {
      setGerando(false);
    }
  }

  return (
    <div className="space-y-2">
      <DocumentTemplate
        variant="screen"
        procedimento={procedimento}
        denunciado={identificacao}
        tipo="IPM"
        subtitulo="Resolução final do inquérito"
        prolatorNome={prolator}
        prolatorCargo={cargoLabelFull(cargo)}
        data={quando}
        markerClass="bg-status-investigacao"
        campos={[
          ...camposBase,
          { label: "Relato dos fatos", valor: relatoNode, block: true },
        ]}
      />

      <div className="pointer-events-none fixed left-[-10000px] top-0" aria-hidden>
        <DocumentTemplate
          ref={pdfRef}
          variant="pdf"
          procedimento={procedimento}
          denunciado={identificacao}
          tipo="IPM"
          subtitulo="Resolução final do inquérito"
          prolatorNome={prolator}
          prolatorCargo={cargoLabelFull(cargo)}
          data={quando}
          markerClass="bg-status-investigacao"
          campos={[
            ...camposBase,
            { label: "Relato dos fatos", valor: relatoNodePdf, block: true },
          ]}
        />
      </div>

      <div className="flex justify-end">
        <button
          onClick={exportarPdf}
          disabled={gerando}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" /> {gerando ? "Gerando..." : "Exportar PDF"}
        </button>
      </div>
    </div>
  );
}


function VerAtoDialog({
  movimentoId,
  especie,
  teor,
  quando,
  prolator,
  cargo,
  procedimento,
  denunciado,
  portariaDados,
  onClose,
}: {
  movimentoId?: string;
  especie: "despacho" | "decisao" | "portaria" | "mandado" | "ata";
  teor: string;
  quando: string;
  prolator: string;
  cargo: string;
  procedimento: string;
  denunciado: string;
  portariaDados?: unknown;
  onClose: () => void;
}) {
  const pdfRef = useDocumentRef();
  const [gerando, setGerando] = useState(false);

  const assunto =
    especie === "portaria" ? "Portaria Inaugural" : especie === "decisao" ? "Decisão" : "Despacho";
  const titulo = assunto;
  const portariaEstruturada = especie === "portaria" && isPortariaDados(portariaDados) ? portariaDados : null;

  const exportarAto = useExportarAto();

  async function baixarPdf() {
    if (exportarAto && movimentoId) {
      setGerando(true);
      try {
        await exportarAto(movimentoId);
      } catch (e) {
        toast.error((e as Error)?.message || "Falha ao gerar o PDF.");
      } finally {
        setGerando(false);
      }
      return;
    }
    if (!pdfRef.current) return;
    setGerando(true);
    try {
      const fname = `${assunto.replace(/\s+/g, "_")}_${procedimento.replace(/[^\w-]/g, "_")}.pdf`;
      if (portariaEstruturada) await exportPortariaToPdf(pdfRef.current, fname);
      else await exportDocumentToPdf(pdfRef.current, fname);
    } finally {
      setGerando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-start overflow-y-auto bg-black/70 p-4">
      <div className="mx-auto w-full max-w-[220mm]">
        <div className="mb-3 flex items-center justify-between rounded-md bg-surface p-3">
          <div>
            <h3 className="font-serif text-lg">{titulo}</h3>
            <div className="text-xs text-muted-foreground">
              {prolator} · {cargoLabelFull(cargo)} ·{" "}
              <span className="tabular">{new Date(quando).toLocaleString("pt-BR")}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={baixarPdf}
              disabled={gerando}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> {gerando ? "Gerando..." : "Baixar PDF"}
            </button>
            <button onClick={onClose} className="rounded-md border border-border p-1.5 hover:bg-surface-2">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className={portariaEstruturada ? "" : "surface p-5"}>
          {portariaEstruturada ? <PortariaTemplate dados={portariaEstruturada} variant="screen" /> : <>
          <DocumentTemplate
            variant="screen"
            procedimento={procedimento}
            denunciado={denunciado}
            tipo={ATO_TIPO[especie]}
            prolatorNome={prolator}
            prolatorCargo={cargoLabelFull(cargo)}
            data={quando}
            markerClass={ATO_MARKER[especie]}
          >
            {renderAtoBody(especie, teor)}
          </DocumentTemplate>
          </>}
        </div>

        {/* PDF invisível */}
        <div className="pointer-events-none fixed left-[-10000px] top-0" aria-hidden>
          {portariaEstruturada ? (
            <PortariaTemplate ref={pdfRef} dados={portariaEstruturada} variant="pdf" />
          ) : (
            <DocumentTemplate
            ref={pdfRef}
            variant="pdf"
            procedimento={procedimento}
            denunciado={denunciado}
            assunto={assunto}
            prolatorNome={prolator}
            prolatorCargo={cargoLabelFull(cargo)}
            data={quando}
          >
            {renderAtoBody(especie, teor, true)}
            </DocumentTemplate>
          )}
        </div>
      </div>
    </div>
  );
}

function ProrrogarDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const fn = useServerFn(prorrogar);
  const TEXTO_PADRAO =
    "Prorrogue-se por 30 (trinta) dias o presente procedimento, considerando a remarcação da oitiva por parte do(s) denunciado(s), nos termos do art.93-C do Manual de Procedimentos.";
  const [j, setJ] = useState(TEXTO_PADRAO);
  const [anexos, setAnexos] = useState<AtoAnexo[]>([]);
  const m = useMutation({
    mutationFn: () => fn({ data: { denuncia_id: id, justificativa: j, anexos } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", id] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      onClose();
    },
  });
  return (
    <Modal title="Prorrogar prazo em 30 dias" onClose={onClose}>
      <div className="mb-2 text-xs text-muted-foreground">
        Aplicável somente por remarcação de oitiva a pedido do denunciado. Texto padronizado abaixo — ajuste se necessário ao caso concreto.
      </div>
      <textarea
        rows={6}
        className="input"
        value={j}
        onChange={(e) => setJ(e.target.value)}
      />
      <div className="mt-3">
        <div className="mb-1 text-[0.7rem] uppercase tracking-wider text-muted-foreground">
          Anexos (imagens-prova)
        </div>
        <AtoAnexosUploader denunciaId={id} value={anexos} onChange={setAnexos} />
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={j.trim().length < 10 || m.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          Prorrogar (+30 dias)
        </button>
      </div>
    </Modal>
  );
}

function OitivaDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const fn = useServerFn(juntarOitiva);
  const [ident, setIdent] = useState("");
  const [url, setUrl] = useState("");
  const [dataO, setDataO] = useState("");
  const m = useMutation({
    mutationFn: () =>
      fn({ data: { denuncia_id: id, identificacao: ident, url, data: dataO || null } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", id] });
      onClose();
    },
  });
  return (
    <Modal title="Juntar oitiva" onClose={onClose}>
      <label className="grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">Identificação</span>
        <input className="input" value={ident} onChange={(e) => setIdent(e.target.value)} />
      </label>
      <label className="mt-3 grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">
          URL da gravação
        </span>
        <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." />
      </label>
      <label className="mt-3 grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">Data</span>
        <input type="date" className="input" value={dataO} onChange={(e) => setDataO(e.target.value)} />
      </label>
      {m.isError && (
        <div className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive-foreground">
          URL inválida ou dados incompletos.
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={ident.length < 2 || !url || m.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          Juntar
        </button>
      </div>
    </Modal>
  );
}

function ExcluirDenunciadoDialog({
  denunciaId,
  policial,
  ultimo,
  onClose,
}: {
  denunciaId: string;
  policial: { id: string; nome: string; rg_funcional: string | null; unidade: string | null };
  ultimo: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(excluirDenunciado);
  const [motivo, setMotivo] = useState("");
  const m = useMutation({
    mutationFn: () => fn({ data: { policial_id: policial.id, motivo: motivo.trim() } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", denunciaId] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      toast.success(`${policial.nome} excluído do polo passivo.`);
      onClose();
    },
  });
  return (
    <Modal title="Excluir do polo passivo" onClose={onClose}>
      <div className="rounded-md border border-border bg-surface-2/40 p-3 text-sm">
        <div className="font-medium">{policial.nome}</div>
        <div className="text-xs text-muted-foreground">
          {policial.rg_funcional ?? "sem matrícula"}
          {policial.unidade ? ` · ${policial.unidade}` : ""}
        </div>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        O denunciado deixa de figurar no polo passivo deste processo. A exclusão, com o motivo, fica
        registrada na linha do tempo (retificação).
      </p>
      {ultimo && (
        <div className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          Este é o único denunciado: o processo ficará sem ninguém no polo passivo até que outro
          seja incluído.
        </div>
      )}
      <label className="mt-3 grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">Motivo (obrigatório)</span>
        <textarea
          rows={3}
          className="input"
          autoFocus
          value={motivo}
          placeholder="Ex.: autoria não confirmada; incluído por engano; desmembramento…"
          onChange={(e) => setMotivo(e.target.value)}
        />
      </label>
      {m.isError && (
        <div className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive-foreground">
          {(m.error as Error)?.message || "Não foi possível excluir o denunciado."}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={motivo.trim().length < 5 || m.isPending}
          className="rounded-md bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground disabled:opacity-50"
        >
          {m.isPending ? "Excluindo..." : "Excluir do polo passivo"}
        </button>
      </div>
    </Modal>
  );
}

function RetificarDialog({
  denunciaId,
  policial,
  podeEditarCargo,
  onClose,
}: {
  denunciaId: string;
  policial: { id: string; nome: string; rg_funcional: string | null; unidade: string | null; cargo: string | null };
  podeEditarCargo: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(retificarDenunciado);
  const addFn = useServerFn(adicionarDenunciado);
  const novo = !policial.id;
  const [nome, setNome] = useState(policial.nome);
  const [mat, setMat] = useState(policial.rg_funcional ?? "");
  const [unidade, setUnidade] = useState<string>(policial.unidade ?? "");
  const [cargoPol, setCargoPol] = useState<string>(policial.cargo ?? "");
  const [motivo, setMotivo] = useState("");
  const m = useMutation({
    mutationFn: (): Promise<unknown> =>
      novo
        ? addFn({
            data: {
              denuncia_id: denunciaId,
              nome,
              rg_funcional: mat || null,
              unidade: (unidade || null) as typeof UNIDADES[number] | null,
              cargo: (cargoPol || null) as typeof CARGOS_POLICIAIS[number] | null,
              motivo: motivo || null,
            },
          })
        : fn({
        data: {
          policial_id: policial.id,
          nome,
          rg_funcional: mat || null,
          unidade: (unidade || null) as typeof UNIDADES[number] | null,
          cargo: (cargoPol || null) as typeof CARGOS_POLICIAIS[number] | null,
          motivo: motivo || null,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", denunciaId] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      onClose();
    },
  });
  const semMudanca =
    !novo &&
    nome.trim() === policial.nome &&
    (mat.trim() || null) === (policial.rg_funcional ?? null) &&
    (unidade || null) === (policial.unidade ?? null) &&
    (cargoPol || null) === (policial.cargo ?? null);
  return (
    <Modal title={novo ? "Adicionar denunciado" : "Retificar denunciado"} onClose={onClose}>
      <label className="grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">Nome</span>
        <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} />
      </label>
      <label className="mt-3 grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">Matrícula</span>
        <input className="input" value={mat} onChange={(e) => setMat(e.target.value)} />
      </label>
      <label className="mt-3 grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">Unidade</span>
        <select
          className="input"
          value={unidade}
          onChange={(e) => setUnidade(e.target.value)}
        >
          <option value="">Selecionar...</option>
          {UNIDADES.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">
          Posto/Graduação{!podeEditarCargo && " (somente Corregedor-Geral ou Corregedor)"}
        </span>
        <select
          className="input"
          value={cargoPol}
          disabled={!podeEditarCargo}
          onChange={(e) => setCargoPol(e.target.value)}
        >
          <option value="">Selecionar...</option>
          {CARGOS_POLICIAIS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>

      <label className="mt-3 grid gap-1.5">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">
          Motivo (opcional)
        </span>
        <textarea
          rows={3}
          className="input"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
      </label>
      {m.isError && (
        <div className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive-foreground">
          {(m.error as Error)?.message || "Não foi possível retificar."}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={!nome.trim() || semMudanca || m.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {novo ? "Adicionar denunciado" : "Confirmar retificação"}
        </button>
      </div>
    </Modal>
  );
}

// ============ Acesso do Ministério Público ============
function AcessoMpSection({ denunciaId }: { denunciaId: string }) {
  const qc = useQueryClient();
  const listMembrosFn = useServerFn(listMembrosMp);
  const listAcessosFn = useServerFn(listAcessosMp);
  const concederFn = useServerFn(concederAcessoMp);
  const revogarFn = useServerFn(revogarAcessoMp);
  const [selected, setSelected] = useState<string>("");

  const { data: membros } = useQuery({
    queryKey: ["mp-membros"],
    queryFn: () => listMembrosFn(),
  });
  const { data: acessos } = useQuery({
    queryKey: ["mp-acessos", denunciaId],
    queryFn: () => listAcessosFn({ data: { denuncia_id: denunciaId } }),
  });

  const jaConcedidos = new Set((acessos ?? []).map((a) => a.mp_user_id));
  const disponiveis = (membros ?? []).filter((m) => !jaConcedidos.has(m.id));

  const mConceder = useMutation({
    mutationFn: async () => {
      if (!selected) return;
      await concederFn({ data: { denuncia_id: denunciaId, mp_user_id: selected } });
    },
    onSuccess: () => {
      setSelected("");
      qc.invalidateQueries({ queryKey: ["mp-acessos", denunciaId] });
    },
  });

  const mRevogar = useMutation({
    mutationFn: (id: string) => revogarFn({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mp-acessos", denunciaId] }),
  });

  return (
    <div className="surface p-5">
      <h3 className="font-serif text-lg">Acesso do Ministério Público</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Conceda leitura deste processo a um membro do MP já cadastrado. O acesso é
        exclusivo deste processo — não vale para nenhum outro.
      </p>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="input flex-1"
        >
          <option value="">
            {disponiveis.length === 0
              ? "Nenhum membro do MP disponível"
              : "Selecionar membro do MP..."}
          </option>
          {disponiveis.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nome}
            </option>
          ))}
        </select>
        <button
          onClick={() => mConceder.mutate()}
          disabled={!selected || mConceder.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          Conceder acesso
        </button>
      </div>

      <div className="mt-5">
        <div className="text-xs uppercase tracking-wider text-muted-foreground">
          Concessões ativas
        </div>
        {!acessos || acessos.length === 0 ? (
          <div className="mt-2 text-xs text-muted-foreground">
            Ninguém tem acesso a este processo além da Corregedoria.
          </div>
        ) : (
          <ul className="mt-2 space-y-2">
            {acessos.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 p-3"
              >
                <div>
                  <div className="text-sm font-medium">{a.mp_nome}</div>
                  <div className="text-[11px] text-muted-foreground">
                    Concedido por {a.concedido_por_nome} em{" "}
                    {new Date(a.concedido_em).toLocaleString("pt-BR")}
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (confirm("Revogar o acesso deste membro do MP a este processo?")) {
                      mRevogar.mutate(a.id);
                    }
                  }}
                  className="rounded-md border border-destructive/40 px-3 py-1 text-xs text-destructive-foreground hover:bg-destructive/10"
                >
                  Revogar
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ExcluirDenunciaDialog({
  protocolo,
  onConfirm,
  onClose,
  pending,
  erro,
}: {
  protocolo: string;
  onConfirm: (protocolo: string) => void;
  onClose: () => void;
  pending: boolean;
  erro: string | null;
}) {
  const [texto, setTexto] = useState("");
  const bate = texto.trim() === protocolo;
  return (
    <Modal title="Excluir procedimento definitivamente" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-destructive">
          Esta ação é <strong>definitiva e irreversível</strong>. Todos os dados do
          procedimento — movimentação, oitivas, denunciados, concessões ao MP e
          vínculo com o cidadão — serão apagados do banco e não poderão ser recuperados.
          O número <strong>{protocolo}</strong> não será reaproveitado.
        </p>
        <label className="block">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">
            Para confirmar, digite o número do procedimento
          </span>
          <input
            autoFocus
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={protocolo}
            className="input mt-1 tabular"
          />
        </label>
        {erro && <p className="text-xs text-destructive">{erro}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!bate || pending}
            onClick={() => onConfirm(texto.trim())}
            className="inline-flex items-center gap-1 rounded-md bg-destructive px-3 py-1.5 text-xs text-destructive-foreground disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {pending ? "Excluindo..." : "Excluir definitivamente"}
          </button>
        </div>
      </div>
    </Modal>
  );
}


function CancelarMovDialog({
  movimentoId,
  resumo,
  denunciaId,
  onClose,
}: {
  movimentoId: string;
  resumo: string;
  denunciaId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(cancelarMovimento);
  const [motivo, setMotivo] = useState("");

  const m = useMutation({
    mutationFn: () => fn({ data: { movimento_id: movimentoId, motivo } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", denunciaId] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      toast.success("Movimentação cancelada com sucesso.");
      onClose();
    },
    onError: (e) => {
      toast.error(
        e instanceof Error && e.message
          ? e.message
          : "Falha ao cancelar movimentação. Tente novamente.",
      );
    },
  });

  return (
    <AlertDialog open onOpenChange={(o) => !o && !m.isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancelar movimentação</AlertDialogTitle>
          <AlertDialogDescription>
            A movimentação <strong>{resumo}</strong> permanecerá no histórico marcada como
            cancelada, e um novo lançamento de auditoria será criado. A ação é irreversível.
            Informe a justificativa.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="mt-2 grid gap-1">
          <label className="text-[11px] uppercase tracking-wider text-muted-foreground">
            Justificativa
          </label>
          <textarea
            rows={4}
            className="input"
            autoFocus
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Explique o motivo do cancelamento..."
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={m.isPending}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={motivo.trim().length < 3 || m.isPending}
            onClick={(e) => {
              e.preventDefault();
              m.mutate();
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {m.isPending ? "Cancelando..." : "Confirmar cancelamento"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ExcluirMovSilenciosoDialog({
  movimentoId,
  resumo,
  denunciaId,
  onClose,
}: {
  movimentoId: string;
  resumo: string;
  denunciaId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(excluirMovimentoSilencioso);
  const m = useMutation({
    mutationFn: () => fn({ data: { movimento_id: movimentoId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", denunciaId] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      toast.success("Movimentação excluída.");
      onClose();
    },
    onError: (e) => {
      toast.error(
        e instanceof Error && e.message ? e.message : "Falha ao excluir.",
      );
    },
  });

  return (
    <AlertDialog open onOpenChange={(o) => !o && !m.isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir movimentação permanentemente</AlertDialogTitle>
          <AlertDialogDescription>
            A movimentação <strong>{resumo}</strong> será removida do processo em definitivo,
            sem gerar notificação nem qualquer registro de auditoria. Esta ação é
            exclusiva do Corregedor-Geral e é irreversível.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={m.isPending}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={m.isPending}
            onClick={(e) => {
              e.preventDefault();
              m.mutate();
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {m.isPending ? "Excluindo..." : "Excluir definitivamente"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const MESES_PT = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

function ConvocacaoDialog({
  denunciaId,
  numeroProtocolo,
  onClose,
}: {
  denunciaId: string;
  numeroProtocolo: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(lancarMovimento);
  const sessionFn = useServerFn(getSessionInfo);
  const { data: session } = useQuery({ queryKey: ["session-info"], queryFn: () => sessionFn() });

  const [nome, setNome] = useState("");
  const [rg, setRg] = useState("");
  const [unidade, setUnidade] = useState("");
  const [data, setData] = useState("");
  const [hora, setHora] = useState("");
  const [corpo, setCorpo] = useState("");
  const [modeloAplicado, setModeloAplicado] = useState(false);

  function aplicarModelo() {
    if (!session?.profile || !session.cargo) return;
    const nomeFmt = nome.trim() || "[NOME DO POLICIAL CONVOCADO]";
    const rgFmt = rg.trim() || "[RG]";
    const uniFmt = unidade.trim() || "[UNIDADE]";
    let dataHoraLinha = "**DATA E HORA: [DATA] às [HORA]**";
    if (data) {
      const [yyyy, mm, dd] = data.split("-");
      const mesNome = MESES_PT[Math.max(0, Math.min(11, Number(mm) - 1))] ?? "";
      const [hh, mi] = (hora || "00:00").split(":");
      dataHoraLinha = `**DATA E HORA: ${Number(dd)} de ${mesNome} de ${yyyy}, às ${hh}h${mi}min**`;
    }
    const nomeCorr = session.profile.nome.toUpperCase();
    const cargoCorr = cargoLabelFull(session.cargo).toUpperCase();

    const html =
      `<p><strong>MANDADO DE CITAÇÃO</strong></p>` +
      `<p>Autos nº ${numeroProtocolo}<br/>Convocado(a): ${nomeFmt}, RG ${rgFmt}, ${uniFmt}</p>` +
      `<p>${dataHoraLinha.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</p>` +
      `<p>A Corregedoria da Polícia Militar do Estado de São Paulo, no uso de suas atribuições legais e regulamentares, <strong>CONVOCA</strong> o servidor público qualificado neste instrumento a comparecer à sede da Corregedoria da Polícia Militar do Estado de São Paulo, no dia e horário indicados, a fim de prestar esclarecimentos.</p>` +
      `<p>O não comparecimento sem justificativa acarretará em sanções disciplinares administrativas. Caso não possa comparecer na data e local informados, deve-se entrar em contato via ticket, apresentando justificativa.</p>` +
      `<p>Fica o servidor, ainda, <strong>CIENTIFICADO</strong> dos seguintes termos:</p>` +
      `<p><strong>1)</strong> Da faculdade de constituir advogado regularmente inscrito na OAB para acompanhar o ato;</p>` +
      `<p><strong>2)</strong> De que a ausência de defensor constituído não impedirá a realização do ato, resguardado o direito ao silêncio quanto a perguntas que possam implicar autoacusação;</p>` +
      `<p><strong>3)</strong> Do dever de manter seus dados cadastrais e de contato devidamente atualizados perante a administração policial.</p>` +
      `<p>São Paulo/SP, na data da assinatura digital.</p>` +
      `<p style="text-align:center"><strong>${nomeCorr}</strong></p>` +
      `<p style="text-align:center"><strong>${cargoCorr}</strong></p>`;

    setCorpo(html);
    setModeloAplicado(true);
  }

  const m = useMutation({
    mutationFn: () =>
      fn({
        data: {
          denuncia_id: denunciaId,
          especie: "mandado",
          teor: sanitizeAtoHtml(corpo),
          anexos: [],
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["denuncia", denunciaId] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      toast.success("Convocação expedida.");
      onClose();
    },
    onError: (e) => {
      toast.error(e instanceof Error ? e.message : "Falha ao expedir convocação.");
    },
  });

  const camposFaltando = !nome.trim() || !rg.trim() || !unidade.trim() || !data || !hora;

  return (
    <Modal title="Expedir Convocação" onClose={onClose} size="3xl">
      <div className="grid gap-3 rounded-md border border-border/60 p-3 md:grid-cols-2">
        <label className="grid gap-1 text-xs md:col-span-2">
          <span className="text-muted-foreground">Nome do policial convocado</span>
          <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">RG</span>
          <input className="input" value={rg} onChange={(e) => setRg(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">Unidade</span>
          <input className="input" value={unidade} onChange={(e) => setUnidade(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">Data</span>
          <input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">Horário</span>
          <input type="time" className="input" value={hora} onChange={(e) => setHora(e.target.value)} />
        </label>
        <div className="md:col-span-2">
          <button
            type="button"
            onClick={aplicarModelo}
            disabled={camposFaltando || !session?.profile || !session.cargo}
            className="rounded-md border border-primary/60 bg-primary/10 px-3 py-2 text-xs font-medium text-primary hover:bg-primary/20 disabled:opacity-50"
          >
            Usar texto pré-formatado
          </button>
          {camposFaltando && (
            <span className="ml-2 text-[11px] text-muted-foreground">
              Preencha nome, RG, unidade, data e horário antes de gerar o texto.
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 grid gap-1">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">
          Corpo da convocação (editável)
        </span>
        <RichTextEditor
          value={corpo}
          onChange={setCorpo}
          placeholder={
            modeloAplicado
              ? ""
              : "Clique em «Usar texto pré-formatado» ou digite a convocação livremente."
          }
          minHeight={220}
          enableLineHeight
        />
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
          Cancelar
        </button>
        <button
          onClick={() => m.mutate()}
          disabled={corpo.replace(/<[^>]+>/g, "").trim().length < 50 || m.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {m.isPending ? "Expedindo..." : "Expedir convocação"}
        </button>
      </div>
    </Modal>
  );
}

function ExportarProcessoBtn({
  denunciaId,
  denuncia,

  policiais,
  movimentos,
}: {
  denunciaId: string;
  denuncia: {
    numero_protocolo: string;
    numero_procedimento?: string | null;
    tipo_procedimento?: string | null;
    denunciante_nome: string | null;
    denunciante_anonimo: boolean | null;
    ocorrencia_tipo: string | null;
    unidade: string | null;
    status: string;
    termo_inicial: string;
    acrescimos_dias: number;
    interrupcoes_count: number;
    instaurada_em: string | null;
    created_at: string;
  };
  policiais: Array<{ id: string; nome: string; rg_funcional: string | null; unidade: string | null }>;
  movimentos: Array<{
    id: string;
    especie: string;
    teor: string;
    prolator_nome: string;
    prolator_cargo: string;
    criado_em: string;
    interrompe?: boolean | null;
    prorroga?: boolean | null;
    cancelado_em?: string | null;
    cancelado_por_nome?: string | null;
    motivo_cancelamento?: string | null;
    anexos?: Array<{ nome: string; path: string }> | null;
    portaria_dados?: unknown;
  }>;
}) {
  const [gerando, setGerando] = useState<"novo" | "anterior" | null>(null);
  const peticoes = usePeticoesExport(denunciaId);
  async function gerar(versao: "novo" | "anterior") {
    setGerando(versao);
    try {
      if (versao === "novo")
        await exportProcessoCompletoV2({
          denuncia,
          policiais,
          movimentos,
          oitivas: [],
          peticoes: peticoes.dados(),
        });
      else await exportProcessoCompleto({ denuncia, policiais, movimentos, oitivas: [] });
    } catch (e) {
      toast.error((e as Error)?.message || "Falha ao gerar o PDF do processo.");
    } finally {
      setGerando(null);
    }
  }
  return (
    <span className="inline-flex items-center gap-1">
      <button
        onClick={() => gerar("novo")}
        disabled={gerando !== null}
        title="Exportar processo completo em PDF"
        className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-50"
      >
        <Download className="h-3.5 w-3.5" /> {gerando === "novo" ? "Gerando PDF..." : "Exportar processo (PDF)"}
      </button>
      {/* Exportador anterior mantido como reserva durante a transição. */}
      <button
        onClick={() => gerar("anterior")}
        disabled={gerando !== null}
        title="Gerar o PDF no formato anterior (por imagem)"
        className="rounded-md px-2 py-1.5 text-[11px] text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
      >
        {gerando === "anterior" ? "Gerando..." : "versão anterior"}
      </button>
      <JuntarPeticoesCheckbox ctl={peticoes} />
    </span>
  );
}

function NaturezaInline({
  denunciaId,
  valor,
  podeEditar,
}: {
  denunciaId: string;
  valor: string | null;
  podeEditar: boolean;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(atualizarNatureza);
  const [editando, setEditando] = useState(false);
  const [txt, setTxt] = useState(valor ?? "");
  useEffect(() => setTxt(valor ?? ""), [valor]);

  const m = useMutation({
    mutationFn: (novo: string) => fn({ data: { denuncia_id: denunciaId, ocorrencia_tipo: novo } }),
    onSuccess: () => {
      setEditando(false);
      qc.invalidateQueries({ queryKey: ["denuncia", denunciaId] });
      qc.invalidateQueries({ queryKey: ["denuncias"] });
      toast.success("Natureza atualizada.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!podeEditar || !editando) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        {valor || "Sem natureza"}
        {podeEditar && (
          <button
            type="button"
            onClick={() => setEditando(true)}
            title="Editar natureza"
            className="text-muted-foreground/70 hover:text-foreground"
          >
            <Pencil className="h-3 w-3" />
          </button>
        )}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1">
      <input
        autoFocus
        value={txt}
        onChange={(e) => setTxt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && txt.trim()) m.mutate(txt.trim());
          if (e.key === "Escape") { setTxt(valor ?? ""); setEditando(false); }
        }}
        className="min-w-[220px] rounded-md border border-border bg-input px-2 py-1 text-sm"
      />
      <button
        type="button"
        disabled={m.isPending || !txt.trim()}
        onClick={() => m.mutate(txt.trim())}
        className="rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2 disabled:opacity-50"
      >
        Salvar
      </button>
      <button
        type="button"
        onClick={() => { setTxt(valor ?? ""); setEditando(false); }}
        className="rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2"
      >
        Cancelar
      </button>
    </span>
  );
}

function ObservacoesIndicador({ denunciaId, numero }: { denunciaId: string; numero: string }) {
  const fn = useServerFn(contarObservacoesPorPad);
  const { data } = useQuery({
    queryKey: ["obs-pad-count", denunciaId],
    queryFn: () => fn({ data: { denuncia_id: denunciaId } }) as Promise<{ count: number }>,
  });
  if (!data || data.count === 0) return null;
  return (
    <Link
      to="/observacoes"
      search={{ q: numero }}
      className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs text-primary hover:bg-primary/20"
      title="Observações internas relacionadas a este PAD"
    >
      <Eye className="h-3 w-3" />
      {data.count} observaç{data.count === 1 ? "ão" : "ões"}
    </Link>
  );
}

function ObservacoesPolicialBadge({ nome, matricula }: { nome: string; matricula: string | null }) {
  const fn = useServerFn(contarObservacoesPorPolicial);
  const { data } = useQuery({
    queryKey: ["obs-policial-count", nome, matricula],
    queryFn: () => fn({ data: { nome, matricula } }) as Promise<{ count: number }>,
  });
  if (!data || data.count === 0) return null;
  return (
    <Link
      to="/observacoes"
      search={{ q: matricula || nome }}
      className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary hover:bg-primary/20"
      title="Observações internas sobre este policial"
    >
      <Eye className="h-3 w-3" />
      {data.count}
    </Link>
  );
}

function buildDiscordMandado(params: {
  teor: string;
  numeroProtocolo: string;
  prolatorNome: string;
  prolatorCargo: string;
}): string {
  const { teor, numeroProtocolo, prolatorNome, prolatorCargo } = params;

  // Extrai texto plano do HTML preservando quebras entre parágrafos
  const plain = teor
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Convocado(a): NOME, RG XXX, UNIDADE
  const convMatch = plain.match(/Convocado\(a\):\s*([^\n]+)/i);
  const convocadoLinha = convMatch ? convMatch[1].trim() : "@policial";

  // DATA E HORA: X de MÊS de YYYY, às HHhMMmin
  const dhMatch = plain.match(/DATA E HORA:\s*([^\n]+)/i);
  const dataHora = dhMatch ? dhMatch[1].trim() : "[DATA] às [HORA]";

  return [
    `<:PMESP:1307085628730773534> **CORREGEDORIA DA POLÍCIA MILITAR DO ESTADO DE SÃO PAULO**`,
    ``,
    "```MANDADO DE CITAÇÃO```",
    ``,
    `> Autos nº ${numeroProtocolo}`,
    `> Convocado(a): ${convocadoLinha}`,
    ``,
    `**DATA E HORA: ${dataHora}**`,
    ``,
    `A Corregedoria da Polícia Militar do Estado de São Paulo, no uso de suas atribuições legais e regulamentares, **CONVOCA **o servidor público qualificado neste instrumento a comparecer à sede da Corregedoria da Polícia Militar do Estado de São Paulo, no dia e horário indicados, a fim de prestar esclarecimentos.`,
    ``,
    `O não comparecimento sem justificativa acarretará em sanções disciplinares administrativas. Caso não possa comparecer na data e local informados, deve-se entrar em contato via ticket, apresentando justificativa.`,
    ``,
    `Fica o servidor, ainda, **CIENTIFICADO **dos seguintes termos:`,
    ``,
    `**1)** Da faculdade de constituir advogado regularmente inscrito na OAB para acompanhar o ato;`,
    `**2)** De que a ausência de defensor constituído não impedirá a realização do ato, resguardado o direito ao silêncio quanto a perguntas que possam implicar autoacusação;`,
    `**3)** Do dever de manter seus dados cadastrais e de contato devidamente atualizados perante a administração policial.`,
    ``,
    `São Paulo/SP, na data da assinatura digital.`,
    ``,
    "```" + `${prolatorNome}\n${prolatorCargo}` + "```",
  ].join("\n");
}

function TextoDiscordDialog({
  teor,
  numeroProtocolo,
  prolatorNome,
  prolatorCargo,
  onClose,
}: {
  teor: string;
  numeroProtocolo: string;
  prolatorNome: string;
  prolatorCargo: string;
  onClose: () => void;
}) {
  const texto = buildDiscordMandado({ teor, numeroProtocolo, prolatorNome, prolatorCargo });
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      toast.success("Texto copiado para a área de transferência.");
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      toast.error("Não foi possível copiar. Selecione e copie manualmente.");
    }
  }

  return (
    <Modal title="Texto formatado para Discord" onClose={onClose} size="3xl">
      <p className="text-xs text-muted-foreground">
        Texto já formatado com a sintaxe do Discord (negrito, blocos de código e citação). Basta
        colar no canal desejado.
      </p>
      <textarea
        readOnly
        value={texto}
        className="mt-3 h-[420px] w-full resize-none rounded-md border border-border bg-surface-2 p-3 font-mono text-xs leading-relaxed text-foreground"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-border px-4 py-2 text-sm"
        >
          Fechar
        </button>
        <button
          type="button"
          onClick={copiar}
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Copy className="h-4 w-4" />
          {copiado ? "Copiado!" : "Copiar texto"}
        </button>
      </div>
    </Modal>
  );
}

type DenuncianteAdicional = {
  id: string;
  nome: string | null;
  identificador: string | null;
  contato: string | null;
  anonimo: boolean;
  observacoes: string | null;
  criado_por_nome: string | null;
  created_at: string;
};

function DenuncianteLinha({
  d,
}: {
  d: { nome: string | null; identificador: string | null; contato: string | null; anonimo: boolean };
}) {
  if (d.anonimo) return <span>Anônimo</span>;
  if (!d.nome) return <span className="text-muted-foreground">Não informado</span>;
  return (
    <span>
      {d.nome}
      {d.identificador && <span className="text-muted-foreground"> · {d.identificador}</span>}
      {d.contato && <span className="text-muted-foreground"> · {d.contato}</span>}
    </span>
  );
}

function DenunciantesBlock({
  principal,
  adicionais,
  denunciaId,
  podeGerenciar,
  onChanged,
}: {
  principal: { nome: string | null; identificador: string | null; contato: string | null; anonimo: boolean };
  adicionais: DenuncianteAdicional[];
  denunciaId: string;
  podeGerenciar: boolean;
  onChanged: () => void;
}) {
  const [editando, setEditando] = useState<DenuncianteAdicional | null>(null);
  const [adicionando, setAdicionando] = useState(false);

  const addFn = useServerFn(adicionarDenunciante);
  const updFn = useServerFn(atualizarDenunciante);
  const delFn = useServerFn(removerDenunciante);

  const mDel = useMutation({
    mutationFn: (id: string) => delFn({ data: { id } }),
    onSuccess: onChanged,
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro ao remover."),
  });

  return (
    <div className="flex flex-col gap-1.5">
      <DenuncianteLinha d={principal} />
      {adicionais.map((d) => (
        <div key={d.id} className="flex items-center gap-2">
          <DenuncianteLinha d={d} />
          {d.observacoes && (
            <span className="text-xs text-muted-foreground italic">— {d.observacoes}</span>
          )}
          {podeGerenciar && (
            <>
              <button
                type="button"
                onClick={() => setEditando(d)}
                className="rounded-md border border-border p-1 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                title="Editar denunciante"
                aria-label="Editar denunciante"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm("Remover este denunciante?")) mDel.mutate(d.id);
                }}
                className="rounded-md border border-border p-1 text-muted-foreground hover:bg-surface-2 hover:text-destructive"
                title="Remover denunciante"
                aria-label="Remover denunciante"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      ))}
      {podeGerenciar && (
        <div className="mt-1">
          <button
            type="button"
            onClick={() => setAdicionando(true)}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-surface-2 hover:text-foreground"
          >
            <Plus className="h-3 w-3" /> Adicionar denunciante
          </button>
        </div>
      )}

      {adicionando && (
        <DenuncianteFormDialog
          titulo="Adicionar denunciante"
          onClose={() => setAdicionando(false)}
          onSubmit={async (v) => {
            await addFn({ data: { denuncia_id: denunciaId, ...v } });
            setAdicionando(false);
            onChanged();
          }}
        />
      )}
      {editando && (
        <DenuncianteFormDialog
          titulo="Editar denunciante"
          inicial={editando}
          onClose={() => setEditando(null)}
          onSubmit={async (v) => {
            await updFn({ data: { id: editando.id, ...v } });
            setEditando(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function DenuncianteFormDialog({
  titulo,
  inicial,
  onClose,
  onSubmit,
}: {
  titulo: string;
  inicial?: DenuncianteAdicional;
  onClose: () => void;
  onSubmit: (v: {
    nome: string | null;
    identificador: string | null;
    contato: string | null;
    anonimo: boolean;
    observacoes: string | null;
  }) => Promise<void>;
}) {
  const [anonimo, setAnonimo] = useState(inicial?.anonimo ?? false);
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const [identificador, setIdentificador] = useState(inicial?.identificador ?? "");
  const [contato, setContato] = useState(inicial?.contato ?? "");
  const [observacoes, setObservacoes] = useState(inicial?.observacoes ?? "");
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setSaving(true);
    try {
      await onSubmit({
        nome: nome.trim() || null,
        identificador: identificador.trim() || null,
        contato: contato.trim() || null,
        anonimo,
        observacoes: observacoes.trim() || null,
      });
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} title={titulo}>
      <form onSubmit={submit} className="grid gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={anonimo} onChange={(e) => setAnonimo(e.target.checked)} />
          Denunciante anônimo
        </label>
        {!anonimo && (
          <>
            <label className="grid gap-1 text-sm">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">Nome *</span>
              <input
                className="rounded-md border border-border bg-input px-3 py-2 text-sm"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required={!anonimo}
                maxLength={200}
              />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">Identificador (CPF, RG, ID)</span>
              <input
                className="rounded-md border border-border bg-input px-3 py-2 text-sm"
                value={identificador}
                onChange={(e) => setIdentificador(e.target.value)}
                maxLength={200}
              />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">Contato</span>
              <input
                className="rounded-md border border-border bg-input px-3 py-2 text-sm"
                value={contato}
                onChange={(e) => setContato(e.target.value)}
                maxLength={200}
              />
            </label>
          </>
        )}
        <label className="grid gap-1 text-sm">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">Observações (interno)</span>
          <textarea
            rows={2}
            className="rounded-md border border-border bg-input px-3 py-2 text-sm"
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            maxLength={2000}
          />
        </label>
        {erro && <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive-foreground">{erro}</div>}
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}



