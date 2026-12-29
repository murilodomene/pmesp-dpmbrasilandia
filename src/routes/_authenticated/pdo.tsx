import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { getSessionInfo } from "@/lib/usuarios.functions";
import {
  createPdo,
  listPdos,
  getPdo,
  gerarProcedimentoDoPdo,
  excluirPdo,
  listCorregedoresPdo,
} from "@/lib/pdo.functions";
import { Plus, ArrowRight, X, Trash2, Loader2, Search, Download } from "lucide-react";
import { ITENS_PDO, ESTADOS_PDO, DESFECHOS_PDO, FUNCOES_EQUIPE_PDO, type FuncaoEquipePdo } from "@/lib/pdo-rotulos";
import { exportPdoPdf } from "@/lib/exportProcesso";

export const Route = createFileRoute("/_authenticated/pdo")({
  component: PdoPage,
});

const ITENS = ITENS_PDO;
const ESTADOS = ESTADOS_PDO;
const DESFECHOS = DESFECHOS_PDO;

const CARGO_LABEL: Record<string, string> = {
  ssp: "SSP",
  cmtg: "CMTG",
  corregedor_geral: "Corregedor-Geral",
  subcorregedor_geral: "Subcorregedor-Geral",
  corregedor_supervisor: "Corregedor Supervisor",
  corregedor: "Corregedor",
};

const DESFECHO_DISCORD: Record<string, string> = {
  regular: "REGULAR",
  sanada: "IRREGULARIDADE SANADA NO LOCAL",
  gera_procedimento: "IRREGULARIDADE QUE ORIGINA PROCEDIMENTO",
};

const CARGO_DISCORD: Record<string, string> = {
  ssp: "SSP",
  cmtg: "CMTG",
  corregedor_geral: "Corregedor Geral",
  subcorregedor_geral: "Subcorregedor Geral",
  corregedor_supervisor: "Corregedor Supervisor",
  corregedor: "Corregedor",
};

const EMOJI_DPM = "<:DPM:1333701605769613335>";
const FUSO = "America/Sao_Paulo";

function dataPdo(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: FUSO }) : "—";
}
function horaPdo(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: FUSO }) : "—";
}
/** "Cb PM Pedro Henrique (RE 31877)" — ou "—" quando a função ficou vaga. */
function membroPdo(m: any): string {
  if (!m?.nome?.trim()) return "—";
  const nome = [m.cargo?.trim(), m.nome.trim()].filter(Boolean).join(" ");
  return m.matricula?.trim() ? `${nome} (RE ${m.matricula.trim()})` : nome;
}
function membroPorFuncao(pdo: any, funcao: string): any {
  return (Array.isArray(pdo.equipe) ? pdo.equipe : []).find((m: any) => m?.funcao === funcao);
}
function vtrPdo(pdo: any): string {
  return [pdo.vtr_prefixo, pdo.vtr_placa, pdo.vtr_unidade].filter((x) => x && String(x).trim()).join(" · ") || "—";
}

/**
 * Modelo 2 (patrulhamento), no espaçamento exato do modelo da Corregedoria:
 * linha em branco entre os blocos; início/encerramento e as funções da equipe
 * ficam em linhas seguidas.
 */
function pdoDiscordTextPatrulhamento(pdo: any): string {
  const texto = (v: string | null | undefined) => v?.trim() || "Sem alteração.";
  const blocos = [
    `${EMOJI_DPM} ** Corregedoria Geral da Polícia Militar do Estado de São Paulo**`,
    "```PATRULHAMENTO OSTENSIVO DISCIPLINAR```",
    `**DATA DA REALIZAÇÃO DO PDO:** ${dataPdo(pdo.abordagem_em)}`,
    `**HORÁRIO DE INÍCIO:** ${horaPdo(pdo.abordagem_em)}\n**HORÁRIO DE ENCERRAMENTO:** ${horaPdo(pdo.encerramento_em)}`,
    "**EQUIPE CORREGEDORA:**",
    FUNCOES_EQUIPE_PDO.map((f) => `**${f}:** ${membroPdo(membroPorFuncao(pdo, f))}`).join("\n"),
    `**VIATURA EMPREGADA:** ${vtrPdo(pdo)}`,
    `**REGIÕES E UNIDADES FISCALIZADAS:** ${texto(pdo.regioes ?? pdo.local)}`,
    `**OCORRÊNCIAS, IRREGULARIDADES OU SITUAÇÕES OBSERVADAS:** ${texto(pdo.ocorrencias)}`,
    `**ABORDAGENS REALIZADAS E RESPECTIVAS PROVIDÊNCIAS:** ${texto(pdo.abordagens_texto)}`,
  ];
  return blocos.join("\n\n");
}

function pdoDiscordText(pdo: any): string {
  if ((pdo.modelo ?? 1) >= 2) return pdoDiscordTextPatrulhamento(pdo);
  const E = EMOJI_DPM;
  const join = (...p: (string | undefined | null)[]) => p.filter((x) => x && String(x).trim()).join(" · ");
  const cargoAssinatura =
    CARGO_DISCORD[pdo.lavrado_por_cargo] ?? (pdo.lavrado_por_cargo ? String(pdo.lavrado_por_cargo) : "");
  const vtr = join(pdo.vtr_prefixo, pdo.vtr_placa, pdo.vtr_unidade) || "—";
  const equipe = (pdo.equipe ?? []).map((m: any) => join(m.cargo, m.nome, m.matricula));
  const abordados = (Array.isArray(pdo.abordados) ? pdo.abordados : []).map((a: any, i: number) =>
    join(`P${i + 1}`, a.nome, a.matricula, a.cargo),
  );
  const itens = (pdo.itens ?? []).map((it: any) => {
    const label = ITENS.find((x) => x.chave === it.chave)?.label ?? it.chave;
    const est = ESTADOS.find((e) => e.v === it.estado)?.l ?? it.estado;
    return `${label}: ${est}${it.observacao ? ` — ${it.observacao}` : ""}`;
  });
  // Uma única linha em branco entre cada linha do modelo.
  return [
    `${E}** Corregedoria Geral da Polícia Militar do Estado de São Paulo**`,
    "```PATRULHAMENTO OSTENSIVO DISCIPLINAR```",
    `DATA/HORA: ${new Date(pdo.abordagem_em).toLocaleString("pt-BR")}`,
    `LOCAL: ${pdo.local}`,
    `VTR: ${vtr}`,
    `DESFECHO: ${DESFECHO_DISCORD[pdo.desfecho] ?? String(pdo.desfecho).toUpperCase()}`,
    "EQUIPE CORREGEDORA:",
    ...(equipe.length ? equipe : ["—"]),
    "FISCALIZADOS:",
    ...(abordados.length ? abordados : ["—"]),
    "ITENS VERIFICADOS: ",
    ...(itens.length ? itens : ["—"]),
    `RELATO: ${pdo.relato?.trim() || "Sem alteração."}`,
    `> ${pdo.lavrado_por_nome}`,
    cargoAssinatura ? `> ${E} ${cargoAssinatura}` : `> ${E}`,
  ].join("\n\n");
}


function PdoPage() {
  const sessionFn = useServerFn(getSessionInfo);
  const listFn = useServerFn(listPdos);
  const { data: session } = useQuery({ queryKey: ["session-info"], queryFn: () => sessionFn() });
  const { data: pdos } = useQuery({ queryKey: ["pdos"], queryFn: () => listFn() });

  const [aberto, setAberto] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [busca, setBusca] = useState("");
  const [filtroDesfecho, setFiltroDesfecho] = useState<"" | "regular" | "sanada" | "gera_procedimento" | "aguardando">("");
  const [periodo, setPeriodo] = useState<"30" | "90" | "365" | "tudo">("30");
  const [opm, setOpm] = useState("");
  const [limite, setLimite] = useState(25);
  const [baixando, setBaixando] = useState<string | null>(null);
  const [excluir, setExcluir] = useState<{ id: string; numero: string } | null>(null);
  const getFn = useServerFn(getPdo);

  async function baixarPdf(id: string) {
    setBaixando(id);
    try {
      const pdo = await getFn({ data: { id } });
      await exportPdoPdf(pdo as never);
    } catch (e) {
      toast.error((e as Error)?.message || "Falha ao gerar o PDF do PDO.");
    } finally {
      setBaixando(null);
    }
  }

  const cargo = session?.cargo ?? null;
  const isStaff = cargo && cargo !== "cidadao" && cargo !== "mp";
  const canDelete = cargo === "corregedor_geral" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor");
  const canGenerate =
    cargo === "ssp" || cargo === "cmtg" || cargo === "corregedor_geral" || cargo === "corregedor" || (cargo === "subcorregedor_geral" || cargo === "corregedor_supervisor");

  // Período e OPM valem para os indicadores e para a lista.
  const doPeriodo = useMemo(() => {
    const desde = periodo === "tudo" ? 0 : Date.now() - Number(periodo) * 864e5;
    return (pdos ?? []).filter(
      (p: any) => new Date(p.abordagem_em).getTime() >= desde && (!opm || p.vtr_unidade === opm),
    );
  }, [pdos, periodo, opm]);
  const opms = useMemo(
    () => Array.from(new Set((pdos ?? []).map((p: any) => p.vtr_unidade).filter(Boolean))).sort() as string[],
    [pdos],
  );
  const aguardando = (p: any) => p.desfecho === "gera_procedimento" && !p.procedimento_id;
  const contagem = {
    total: doPeriodo.length,
    regular: doPeriodo.filter((p: any) => p.desfecho === "regular").length,
    sanada: doPeriodo.filter((p: any) => p.desfecho === "sanada").length,
    gera: doPeriodo.filter((p: any) => p.desfecho === "gera_procedimento").length,
    aguardando: doPeriodo.filter(aguardando).length,
  };

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return doPeriodo.filter((p: any) => {
      if (filtroDesfecho === "aguardando" ? !aguardando(p) : filtroDesfecho && p.desfecho !== filtroDesfecho) return false;
      if (!q) return true;
      const pessoas = [
        ...(Array.isArray(p.abordados) ? p.abordados : []),
        ...(Array.isArray(p.equipe) ? p.equipe : []),
      ];
      return (
        [p.numero, p.vtr_prefixo, p.vtr_placa, p.vtr_unidade, p.local, p.procedimento_numero].some((v) =>
          String(v ?? "").toLowerCase().includes(q),
        ) || pessoas.some((a: any) => `${a?.nome ?? ""} ${a?.matricula ?? ""}`.toLowerCase().includes(q))
      );
    });
  }, [doPeriodo, busca, filtroDesfecho]);

  if (!isStaff) {
    return (
      <div className="min-h-screen">
        <Header />
        <div className="mx-auto max-w-5xl p-8 text-sm text-muted-foreground">
          O módulo PDO é restrito a usuários internos ativos.
        </div>
      </div>
    );
  }

  const chip = (ativo: boolean) =>
    `rounded-full border px-3 py-1.5 text-xs transition ${
      ativo ? "border-primary/55 bg-primary/10 font-semibold text-primary" : "border-border hover:bg-surface-2"
    }`;
  const indicadores = [
    { k: "PDOs no período", v: contagem.total, cls: "", filtro: "" as const },
    { k: "Regular", v: contagem.regular, cls: "text-emerald-400", filtro: "regular" as const },
    { k: "Sanada", v: contagem.sanada, cls: "text-sky-300", filtro: "sanada" as const },
    { k: "Gera procedimento", v: contagem.gera, cls: "text-amber-300", filtro: "gera_procedimento" as const },
  ];

  return (
    <div className="min-h-screen">
      <Header />
      <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Fiscalização</div>
            <h1 className="font-serif text-2xl">PDO — Patrulhamento Ostensivo Disciplinar</h1>
          </div>
          <button
            onClick={() => setNovo(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-4 w-4" /> Novo PDO
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
          {indicadores.map((c) => (
            <button
              key={c.k}
              type="button"
              onClick={() => setFiltroDesfecho(c.filtro)}
              className={`surface p-3 text-left transition hover:bg-surface-2 ${filtroDesfecho === c.filtro ? "ring-1 ring-primary/60" : ""}`}
            >
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{c.k}</div>
              <div className={`tabular text-2xl font-semibold ${c.cls}`}>{c.v}</div>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFiltroDesfecho("aguardando")}
            className={`rounded-lg border p-3 text-left transition ${
              contagem.aguardando
                ? "border-amber-500/55 bg-amber-500/10 hover:bg-amber-500/15"
                : "border-border bg-surface hover:bg-surface-2"
            } ${filtroDesfecho === "aguardando" ? "ring-1 ring-primary/60" : ""}`}
          >
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-400">Aguardando procedimento</div>
            <div className="tabular text-2xl font-semibold text-amber-200">{contagem.aguardando}</div>
          </button>
        </div>

        <div className="surface flex flex-wrap items-center gap-2 p-3">
          <label className="flex min-w-[240px] flex-1 items-center gap-2 rounded-md border border-border bg-input px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setLimite(25);
              }}
              placeholder="Nº, VTR, placa, local/região, equipe ou abordado…"
              aria-label="Buscar PDO"
              className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
          {([
            ["", "Todos"],
            ["regular", "Regular"],
            ["sanada", "Sanada"],
            ["gera_procedimento", "Gera procedimento"],
            ["aguardando", "Aguardando procedimento"],
          ] as const).map(([v, l]) => (
            <button key={v || "todos"} type="button" onClick={() => setFiltroDesfecho(v)} className={chip(filtroDesfecho === v)}>
              {l}
            </button>
          ))}
          <select
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value as typeof periodo)}
            aria-label="Período"
            className="rounded-md border border-border bg-input px-2 py-1.5 text-xs"
          >
            <option value="30">Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option>
            <option value="365">Últimos 12 meses</option>
            <option value="tudo">Todo o período</option>
          </select>
          <select
            value={opm}
            onChange={(e) => setOpm(e.target.value)}
            aria-label="OPM"
            className="rounded-md border border-border bg-input px-2 py-1.5 text-xs"
          >
            <option value="">Todas as OPMs</option>
            {opms.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-border bg-background/40 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Nº PDO</th>
                  <th className="px-3 py-2.5">Data / hora</th>
                  <th className="px-3 py-2.5">Local / regiões</th>
                  <th className="px-3 py-2.5">VTR</th>
                  <th className="hidden px-3 py-2.5 2xl:table-cell">Equipe</th>
                  <th className="px-3 py-2.5">Desfecho</th>
                  <th className="px-3 py-2.5">Procedimento</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtrados.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      {(pdos ?? []).length === 0
                        ? "Nenhum PDO registrado."
                        : "Nenhum PDO encontrado com esses filtros."}
                    </td>
                  </tr>
                )}
                {filtrados.slice(0, limite).map((p: any) => (
                  <tr key={p.id} className="hover:bg-surface-2/60">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => setAberto(p.id)}
                        className="font-mono text-xs font-semibold text-primary hover:underline"
                      >
                        {p.numero}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                      {new Date(p.abordagem_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td className="max-w-[200px] truncate px-3 py-2.5" title={p.local}>{p.local}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                      {[p.vtr_prefixo, p.vtr_placa].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="hidden max-w-[200px] truncate px-3 py-2.5 text-muted-foreground 2xl:table-cell">
                      {(Array.isArray(p.equipe) ? p.equipe : [])
                        .map((m: any) => [m?.cargo, m?.nome].filter(Boolean).join(" "))
                        .filter(Boolean)
                        .join(", ") || "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <DesfechoBadge d={p.desfecho} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                      {p.procedimento_id ? (
                        <a href={`/corregedoria?id=${p.procedimento_id}`} className="text-primary hover:underline">
                          {p.procedimento_numero ?? "Aguardando instauração"}
                        </a>
                      ) : aguardando(p) ? (
                        <span className="text-amber-300">Aguardando procedimento</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setAberto(p.id)}
                          className="rounded-md px-2 py-1 text-xs hover:bg-surface-2"
                        >
                          Ver
                        </button>
                        <button
                          type="button"
                          onClick={() => baixarPdf(p.id)}
                          disabled={baixando === p.id}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-surface-2 disabled:opacity-50"
                          aria-label={`Baixar PDF do ${p.numero}`}
                        >
                          {baixando === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                          PDF
                        </button>
                        {canDelete && (
                          <button
                            onClick={() => setExcluir({ id: p.id, numero: p.numero })}
                            aria-label={`Excluir ${p.numero}`}
                            className="rounded-md p-1.5 text-red-500 transition-colors hover:bg-red-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
            <span>
              Mostrando {Math.min(limite, filtrados.length)} de {filtrados.length}
            </span>
            {filtrados.length > limite && (
              <button
                type="button"
                onClick={() => setLimite((n) => n + 25)}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-foreground hover:bg-surface-2"
              >
                Carregar mais
              </button>
            )}
          </div>
        </div>
      </div>

      {novo && (
        <NovoPdoDialog
          session={session}
          onClose={() => setNovo(false)}
          onCreated={(id) => {
            setNovo(false);
            setAberto(id);
          }}
        />
      )}
      {aberto && (
        <VerPdoDialog
          id={aberto}
          canDelete={canDelete}
          canGenerate={canGenerate}
          onClose={() => setAberto(null)}
          onRequestDelete={(id, numero) => setExcluir({ id, numero })}
        />
      )}
      {excluir && (
        <ConfirmarExclusaoDialog
          id={excluir.id}
          numero={excluir.numero}
          onDone={() => {
            setExcluir(null);
            if (aberto === excluir.id) setAberto(null);
          }}
          onClose={() => setExcluir(null)}
        />
      )}
    </div>
  );
}

function DesfechoBadge({ d }: { d: string }) {
  const map: Record<string, { l: string; cls: string }> = {
    regular: { l: "Regular", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30" },
    sanada: { l: "Sanada", cls: "bg-amber-500/10 text-amber-400 border-amber-500/30" },
    gera_procedimento: {
      l: "Origina procedimento",
      cls: "bg-red-500/10 text-red-400 border-red-500/30",
    },
  };
  const it = map[d] ?? { l: d, cls: "" };
  return (
    <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] ${it.cls}`}>{it.l}</span>
  );
}

function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <div className={`surface w-full ${wide ? "max-w-3xl" : "max-w-lg"} overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-border px-4 py-2">
          <h3 className="font-serif text-base">{title}</h3>
          <button onClick={onClose} className="rounded-md p-1 hover:bg-surface-2">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

function NovoPdoDialog({
  session,
  onClose,
  onCreated,
}: {
  session: any;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const qc = useQueryClient();
  const createFn = useServerFn(createPdo);

  const agora = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString();
  const [data, setData] = useState(agora.slice(0, 10));
  const [inicio, setInicio] = useState(agora.slice(11, 16));
  const [fim, setFim] = useState("");
  const [vtr_prefixo, setPrefixo] = useState("");
  const [vtr_placa, setPlaca] = useState("");
  const [vtr_unidade, setUnid] = useState("");

  type Membro = { funcao: FuncaoEquipePdo; cargo: string; nome: string; matricula: string };
  const [equipe, setEquipe] = useState<Membro[]>(() =>
    FUNCOES_EQUIPE_PDO.map((funcao) =>
      funcao === "Encarregado"
        ? {
            funcao,
            cargo: session?.profile?.posto_graduacao ?? "",
            nome: session?.profile?.nome ?? "",
            matricula: session?.profile?.matricula ?? "",
          }
        : { funcao, cargo: "", nome: "", matricula: "" },
    ),
  );
  const corrFn = useServerFn(listCorregedoresPdo);
  const { data: corregedores } = useQuery({
    queryKey: ["pdo-corregedores"],
    queryFn: () => corrFn(),
  });
  const preencheMembro = (i: number, campo: "nome" | "matricula", valor: string) => {
    const achado = (corregedores ?? []).find((c: any) =>
      campo === "nome"
        ? c.nome.toLowerCase() === valor.trim().toLowerCase()
        : !!c.matricula && c.matricula === valor.trim(),
    ) as { nome: string; matricula: string; posto?: string } | undefined;
    setEquipe((eq) =>
      eq.map((x, j) =>
        j !== i
          ? x
          : achado
            ? { ...x, cargo: achado.posto || x.cargo, nome: achado.nome, matricula: achado.matricula }
            : { ...x, [campo]: valor },
      ),
    );
  };

  const [regioes, setRegioes] = useState("");
  const [ocorrencias, setOcorrencias] = useState("");
  const [abordagens, setAbordagens] = useState("");
  const [abordados, setAbordados] = useState([{ nome: "", matricula: "", cargo: "" }]);
  const [desfecho, setDesfecho] = useState<"regular" | "sanada" | "gera_procedimento">("regular");

  // Encerramento antes do início = a patrulha virou a meia-noite.
  const inicioIso = data && inicio ? new Date(`${data}T${inicio}`) : null;
  let fimIso = data && fim ? new Date(`${data}T${fim}`) : null;
  if (inicioIso && fimIso && fimIso < inicioIso) fimIso = new Date(fimIso.getTime() + 864e5);
  const viraDia = !!(inicioIso && fimIso && fimIso.toDateString() !== inicioIso.toDateString());
  const temEquipe = equipe.some((m) => m.nome.trim());
  const faltando = [
    !inicioIso && "data e horário de início",
    !fimIso && "horário de encerramento",
    !temEquipe && "equipe corregedora",
    !regioes.trim() && "regiões e unidades fiscalizadas",
  ].filter(Boolean) as string[];

  const m = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          modelo: 2,
          abordagem_em: inicioIso!.toISOString(),
          encerramento_em: fimIso!.toISOString(),
          vtr_prefixo,
          vtr_placa,
          vtr_unidade,
          equipe: equipe.filter((x) => x.nome.trim()),
          regioes,
          ocorrencias,
          abordagens_texto: abordagens,
          abordados: abordados.filter((a) => a.nome.trim()),
          desfecho,
        } as never,
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["pdos"] });
      toast.success("PDO registrado.");
      onCreated(r.id);
    },
  });

  return (
    <Modal title="Novo PDO — Patrulhamento Ostensivo Disciplinar" onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Data da realização do PDO">
            <input type="date" value={data} onChange={(e) => setData(e.target.value)} className="input" />
          </Field>
          <Field label="Horário de início">
            <input type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} className="input" />
          </Field>
          <Field label="Horário de encerramento">
            <input type="time" value={fim} onChange={(e) => setFim(e.target.value)} className="input" />
          </Field>
        </div>
        {viraDia && (
          <p className="-mt-2 text-xs text-muted-foreground">
            O encerramento é anterior ao início: será registrado como no dia seguinte.
          </p>
        )}

        <Section title="1. Equipe corregedora">
          <datalist id="pdo-corr-nomes">
            {(corregedores ?? []).map((c: any) => (
              <option key={c.nome + c.matricula} value={c.nome}>
                {c.matricula}
              </option>
            ))}
          </datalist>
          <datalist id="pdo-corr-mats">
            {(corregedores ?? []).filter((c: any) => c.matricula).map((c: any) => (
              <option key={c.matricula + c.nome} value={c.matricula}>
                {c.nome}
              </option>
            ))}
          </datalist>
          <div className="space-y-2">
            {equipe.map((mb, i) => (
              <div key={mb.funcao} className="grid gap-2 md:grid-cols-[96px_0.8fr_1.4fr_1fr] md:items-center">
                <span className="text-xs font-semibold text-muted-foreground">
                  {mb.funcao}
                  {i >= 2 && <span className="font-normal"> (opcional)</span>}
                </span>
                <input
                  value={mb.cargo}
                  onChange={(e) => atualiza(setEquipe, i, "cargo", e.target.value)}
                  placeholder="Posto / grad."
                  aria-label={`${mb.funcao}: posto ou graduação`}
                  className="input"
                />
                <input
                  value={mb.nome}
                  list="pdo-corr-nomes"
                  onChange={(e) => preencheMembro(i, "nome", e.target.value)}
                  placeholder="Nome (selecione ou digite)"
                  aria-label={`${mb.funcao}: nome`}
                  className="input"
                />
                <input
                  value={mb.matricula}
                  list="pdo-corr-mats"
                  onChange={(e) => preencheMembro(i, "matricula", e.target.value)}
                  placeholder="Passaporte / Matrícula"
                  aria-label={`${mb.funcao}: matrícula`}
                  className="input"
                />
              </div>
            ))}
          </div>
        </Section>

        <Section title="2. Viatura empregada">
          <div className="grid gap-2 md:grid-cols-3">
            <Field label="Prefixo">
              <input value={vtr_prefixo} onChange={(e) => setPrefixo(e.target.value)} className="input" />
            </Field>
            <Field label="Placa">
              <input value={vtr_placa} onChange={(e) => setPlaca(e.target.value)} className="input" />
            </Field>
            <Field label="Unidade">
              <input value={vtr_unidade} onChange={(e) => setUnid(e.target.value)} className="input" />
            </Field>
          </div>
        </Section>

        <Section title="3. Regiões e unidades fiscalizadas">
          <textarea value={regioes} onChange={(e) => setRegioes(e.target.value)} rows={2} maxLength={2000} className="input" />
        </Section>

        <Section title="4. Ocorrências, irregularidades ou situações observadas">
          <textarea
            value={ocorrencias}
            onChange={(e) => setOcorrencias(e.target.value)}
            rows={4}
            maxLength={6000}
            placeholder="Em branco sai como “Sem alteração.”"
            className="input"
          />
        </Section>

        <Section title="5. Abordagens realizadas e respectivas providências">
          <textarea
            value={abordagens}
            onChange={(e) => setAbordagens(e.target.value)}
            rows={4}
            maxLength={6000}
            placeholder="Em branco sai como “Sem alteração.”"
            className="input"
          />
        </Section>

        <Section
          title="6. Policiais abordados (uso interno)"
          action={
            abordados.length < 20 ? (
              <button
                type="button"
                onClick={() => setAbordados((a) => [...a, { nome: "", matricula: "", cargo: "" }])}
                className="text-xs text-primary hover:underline"
              >
                + adicionar
              </button>
            ) : null
          }
        >
          <p className="text-xs text-muted-foreground">
            Opcional. Não sai no Discord nem no PDF: serve para lançar o PDO na ficha funcional do policial e para
            selecioná-lo ao gerar procedimento.
          </p>
          <div className="space-y-2">
            {abordados.map((a, i) => (
              <div key={i} className="grid gap-2 md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-center">
                <input
                  value={a.nome}
                  onChange={(e) => atualiza(setAbordados, i, "nome", e.target.value)}
                  placeholder="Nome"
                  className="input"
                />
                <input
                  value={a.matricula}
                  onChange={(e) => atualiza(setAbordados, i, "matricula", e.target.value)}
                  placeholder="Matrícula"
                  className="input"
                />
                <input
                  value={a.cargo}
                  onChange={(e) => atualiza(setAbordados, i, "cargo", e.target.value)}
                  placeholder="Posto / grad."
                  className="input"
                />
                <button
                  type="button"
                  disabled={abordados.length === 1}
                  onClick={() => setAbordados((v) => v.filter((_, j) => j !== i))}
                  aria-label="Remover policial"
                  className="rounded-md border border-border px-2 text-xs text-muted-foreground disabled:opacity-30"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </Section>

        <Section title="7. Desfecho (uso interno)">
          <div className="space-y-1">
            {DESFECHOS.map((d) => (
              <label key={d.v} className="flex items-center gap-2 text-sm">
                <input type="radio" name="desfecho" checked={desfecho === d.v} onChange={() => setDesfecho(d.v)} />
                {d.l}
              </label>
            ))}
          </div>
        </Section>

        {m.error && (
          <p className="text-xs text-destructive">
            {m.error instanceof Error ? m.error.message : "Erro ao salvar."}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <div className="text-xs text-muted-foreground">
            {faltando.length ? (
              <>Falta preencher: {faltando.join(", ")}.</>
            ) : (
              <>
                Ao salvar, o PDO será datado e assinado digitalmente por{" "}
                <strong>{session?.profile?.nome}</strong> ({CARGO_LABEL[session?.cargo ?? ""] ?? session?.cargo}).
              </>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={faltando.length > 0 || m.isPending}
              onClick={() => m.mutate()}
              className="rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground disabled:opacity-40"
            >
              {m.isPending ? "Salvando..." : "Salvar PDO"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function atualiza<T>(setter: React.Dispatch<React.SetStateAction<T[]>>, i: number, k: keyof T, v: any) {
  setter((arr) => arr.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
}

function VerPdoDialog({
  id,
  canDelete,
  canGenerate,
  onClose,
  onRequestDelete,
}: {
  id: string;
  canDelete: boolean;
  canGenerate: boolean;
  onClose: () => void;
  onRequestDelete: (id: string, numero: string) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const getFn = useServerFn(getPdo);
  const gerarFn = useServerFn(gerarProcedimentoDoPdo);
  const { data: pdo } = useQuery({ queryKey: ["pdo", id], queryFn: () => getFn({ data: { id } }) });
  const [gerando, setGerando] = useState(false);
  const [baixandoPdf, setBaixandoPdf] = useState(false);

  if (!pdo) return null;
  const abordados = Array.isArray(pdo.abordados) ? pdo.abordados : [];
  const patrulhamento = (pdo.modelo ?? 1) >= 2;
  const relatoPadrao = patrulhamento
    ? [
        pdo.ocorrencias?.trim() && `Ocorrências observadas: ${pdo.ocorrencias.trim()}`,
        pdo.abordagens_texto?.trim() && `Abordagens e providências: ${pdo.abordagens_texto.trim()}`,
      ]
        .filter(Boolean)
        .join("\n\n")
    : (pdo.relato ?? "");
  return (
    <Modal title={pdo.numero} onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        {patrulhamento ? (
          <>
            <div className="grid gap-2 md:grid-cols-4">
              <Info k="Data da realização">{dataPdo(pdo.abordagem_em)}</Info>
              <Info k="Início">{horaPdo(pdo.abordagem_em)}</Info>
              <Info k="Encerramento">{horaPdo(pdo.encerramento_em)}</Info>
              <Info k="Desfecho">
                <DesfechoBadge d={pdo.desfecho} />
              </Info>
            </div>
            <Section title="Equipe corregedora">
              <ul className="space-y-1 text-sm">
                {FUNCOES_EQUIPE_PDO.map((f) => (
                  <li key={f}>
                    <span className="text-muted-foreground">{f}: </span>
                    {membroPdo(membroPorFuncao(pdo, f))}
                  </li>
                ))}
              </ul>
            </Section>
            <Info k="Viatura empregada">{vtrPdo(pdo)}</Info>
            <Section title="Regiões e unidades fiscalizadas">
              <p className="whitespace-pre-wrap text-sm">{pdo.regioes || pdo.local}</p>
            </Section>
            <Section title="Ocorrências, irregularidades ou situações observadas">
              <p className="whitespace-pre-wrap text-sm">{pdo.ocorrencias || "Sem alteração."}</p>
            </Section>
            <Section title="Abordagens realizadas e respectivas providências">
              <p className="whitespace-pre-wrap text-sm">{pdo.abordagens_texto || "Sem alteração."}</p>
            </Section>
            {abordados.length > 0 && (
              <Section title="Policiais abordados (uso interno)">
                <ul className="space-y-1 text-sm">
                  {abordados.map((a: any, i: number) => (
                    <li key={i}>
                      {[a.cargo, a.nome].filter(Boolean).join(" ")}
                      {a.matricula && <span className="text-muted-foreground"> · {a.matricula}</span>}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        ) : (
          <>
        <div className="grid gap-2 md:grid-cols-2">
          <Info k="Data/hora">{new Date(pdo.abordagem_em).toLocaleString("pt-BR")}</Info>
          <Info k="Local">{pdo.local}</Info>
          <Info k="VTR">
            {pdo.vtr_prefixo || "—"}
            {pdo.vtr_placa ? ` · ${pdo.vtr_placa}` : ""}
            {pdo.vtr_unidade ? ` · ${pdo.vtr_unidade}` : ""}
          </Info>
          <Info k="Desfecho">
            <DesfechoBadge d={pdo.desfecho} />
          </Info>
        </div>

        <Section title="Equipe corregedora">
          <ul className="space-y-1 text-sm">
            {(pdo.equipe ?? []).map((m: any, i: number) => (
              <li key={i}>
                {m.cargo && <span className="text-muted-foreground">{m.cargo} · </span>}
                {m.nome}
                {m.matricula && <span className="text-muted-foreground"> · {m.matricula}</span>}
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Abordados">
          {abordados.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhum abordado registrado.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {abordados.map((a: any, i: number) => (
                <li key={i}>
                  <span className="text-muted-foreground">P{i + 1} · </span>
                  {a.nome}
                  {a.matricula && <span className="text-muted-foreground"> · {a.matricula}</span>}
                  {a.cargo && <span className="text-muted-foreground"> · {a.cargo}</span>}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Itens verificados">
          <ul className="space-y-1 text-sm">
            {(pdo.itens ?? []).map((it: any) => {
              const label = ITENS.find((x) => x.chave === it.chave)?.label ?? it.chave;
              const est = ESTADOS.find((e) => e.v === it.estado)?.l ?? it.estado;
              return (
                <li key={it.chave}>
                  <strong>{label}:</strong> {est}
                  {it.observacao && <span className="text-muted-foreground"> — {it.observacao}</span>}
                </li>
              );
            })}
          </ul>
        </Section>

        {pdo.relato && (
          <Section title="Relato">
            <p className="whitespace-pre-wrap text-sm">{pdo.relato}</p>
          </Section>
        )}
          </>
        )}

        <div className="rounded-md border border-border bg-surface-2 p-3 text-xs">
          <div>Datado e assinado digitalmente</div>
          <div className="text-muted-foreground">
            {new Date(pdo.assinado_em).toLocaleString("pt-BR")} — {pdo.lavrado_por_nome} (
            {CARGO_LABEL[pdo.lavrado_por_cargo] ?? pdo.lavrado_por_cargo})
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={async () => {
              setBaixandoPdf(true);
              try {
                await exportPdoPdf(pdo);
              } catch (e) {
                toast.error((e as Error)?.message || "Falha ao gerar o PDF do PDO.");
              } finally {
                setBaixandoPdf(false);
              }
            }}
            disabled={baixandoPdf}
            className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" /> {baixandoPdf ? "Gerando PDF..." : "Baixar PDF"}
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(pdoDiscordText(pdo));
                toast.success("Texto para o Discord copiado.");
              } catch {
                toast.error("Não foi possível copiar.");
              }
            }}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            Copiar para Discord
          </button>
        </div>

        {pdo.desfecho === "gera_procedimento" && (
          <div className="rounded-md border border-border p-3">
            {pdo.procedimento_id ? (
              <div className="flex items-center justify-between gap-2 text-sm">
                <span>
                  Procedimento gerado:{" "}
                  <span className="tabular font-medium">{pdo.procedimento_numero ?? "Aguardando instauração"}</span>
                </span>
                <button
                  onClick={() => navigate({ to: "/corregedoria", search: { id: pdo.procedimento_id } })}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
                >
                  Abrir <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : canGenerate ? (
              <button
                onClick={() => setGerando(true)}
                className="rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground transition-opacity hover:opacity-90"
              >
                Gerar procedimento a partir deste PDO
              </button>
            ) : (
              <p className="text-xs text-muted-foreground">
                Somente cargos da Corregedoria, SSP ou CMTG podem gerar o procedimento.
              </p>
            )}
          </div>
        )}

        <div className="flex justify-between border-t border-border pt-3">
          {canDelete ? (
            <button
              onClick={() => onRequestDelete(id, pdo.numero)}
              className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" /> Excluir PDO
            </button>
          ) : (
            <span />
          )}
          <button
            onClick={onClose}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            Fechar
          </button>
        </div>

        <style>{`.input{background:var(--input);border:1px solid var(--border);border-radius:6px;padding:.5rem .7rem;font-size:.9rem;color:var(--foreground);width:100%}`}</style>
      </div>

      {gerando && (
        <GerarProcedimentoDialog
          pdoId={id}
          abordados={abordados}
          defaultRelato={relatoPadrao}
          defaultUnidade={pdo.vtr_unidade ?? ""}
          gerarFn={gerarFn}
          onClose={() => setGerando(false)}
          onSuccess={(denuncia_id) => {
            qc.invalidateQueries({ queryKey: ["pdos"] });
            qc.invalidateQueries({ queryKey: ["pdo", id] });
            qc.invalidateQueries({ queryKey: ["denuncias"] });
            setGerando(false);
            toast.success("Procedimento gerado. Instaure-o para receber o número (IPM, SINDPM ou APFD).");
            onClose();
            navigate({ to: "/corregedoria", search: { id: denuncia_id } });
          }}
        />
      )}
    </Modal>
  );
}

function GerarProcedimentoDialog({
  pdoId,
  abordados,
  defaultRelato,
  defaultUnidade,
  gerarFn,
  onClose,
  onSuccess,
}: {
  pdoId: string;
  abordados: any[];
  defaultRelato: string;
  defaultUnidade: string;
  gerarFn: ReturnType<typeof useServerFn<typeof gerarProcedimentoDoPdo>>;
  onClose: () => void;
  onSuccess: (denuncia_id: string, protocolo: string) => void;
}) {
  const [busca, setBusca] = useState("");
  const [selecionados, setSelecionados] = useState<number[]>([]);
  const [relato, setRelato] = useState(defaultRelato);
  const [unidade, setUnidade] = useState(defaultUnidade);
  // Policiais que não estão na lista do PDO (ex.: PDO de patrulhamento sem abordados cadastrados).
  const [manuais, setManuais] = useState<{ nome: string; matricula: string; cargo: string }[]>([]);
  const manuaisValidos = manuais.filter((x) => x.nome.trim());

  const pool = useMemo(
    () =>
      abordados
        .map((a: any, i: number) => ({ i, ...a }))
        .filter((a: any) => (a.nome ?? "").trim()),
    [abordados],
  );
  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter(
      (a: any) =>
        a.nome?.toLowerCase().includes(q) ||
        a.matricula?.toLowerCase().includes(q) ||
        a.cargo?.toLowerCase().includes(q),
    );
  }, [pool, busca]);

  const m = useMutation({
    mutationFn: () =>
      gerarFn({
        data: {
          pdo_id: pdoId,
          relato,
          unidade: unidade || null,
          denunciados: [
            ...selecionados.map((i) => ({
              nome: abordados[i].nome,
              matricula: abordados[i].matricula ?? "",
              cargo: abordados[i].cargo ?? "",
            })),
            ...manuaisValidos,
          ],
        },
      }),
    onSuccess: (r) => onSuccess(r.denuncia_id, r.protocolo),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro ao gerar procedimento."),
  });

  const toggle = (i: number) =>
    setSelecionados((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));

  return (
    <Modal title="Gerar Procedimento" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div>
          <label className="text-xs uppercase tracking-wider text-muted-foreground">
            Selecione os policiais denunciados
          </label>
          <div className="mt-2 flex items-center gap-2 rounded-md border border-border bg-input px-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome, matrícula ou cargo..."
              className="w-full bg-transparent py-2 text-sm outline-none"
            />
          </div>

          {selecionados.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {selecionados.map((i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs text-primary"
                >
                  {abordados[i]?.nome}
                  <button
                    onClick={() => toggle(i)}
                    aria-label={`Remover ${abordados[i]?.nome}`}
                    className="hover:opacity-80"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="mt-2 max-h-60 overflow-y-auto rounded-md border border-border">
            {filtrados.length === 0 ? (
              <div className="p-3 text-xs text-muted-foreground">
                {pool.length === 0
                  ? "Nenhum policial cadastrado neste PDO — use “+ adicionar policial” abaixo."
                  : "Nenhum policial encontrado."}
              </div>
            ) : (
              filtrados.map((a: any) => {
                const checked = selecionados.includes(a.i);
                return (
                  <button
                    key={a.i}
                    onClick={() => toggle(a.i)}
                    className={`flex w-full items-start gap-2 border-b border-border/50 p-2 text-left text-sm transition-colors last:border-b-0 hover:bg-surface-2 ${
                      checked ? "bg-primary/5" : ""
                    }`}
                  >
                    <input type="checkbox" checked={checked} readOnly className="mt-1" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{a.nome}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {a.cargo || "—"}
                        {a.matricula ? ` · ${a.matricula}` : ""}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-muted-foreground">Outros policiais</span>
            <button
              type="button"
              onClick={() => setManuais((v) => [...v, { nome: "", matricula: "", cargo: "" }])}
              className="text-xs text-primary hover:underline"
            >
              + adicionar policial
            </button>
          </div>
          {manuais.map((x, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1.4fr_1fr_1fr_auto]">
              <input
                value={x.nome}
                onChange={(e) => atualiza(setManuais, i, "nome", e.target.value)}
                placeholder="Nome"
                className="input"
              />
              <input
                value={x.matricula}
                onChange={(e) => atualiza(setManuais, i, "matricula", e.target.value)}
                placeholder="Matrícula"
                className="input"
              />
              <input
                value={x.cargo}
                onChange={(e) => atualiza(setManuais, i, "cargo", e.target.value)}
                placeholder="Posto / grad."
                className="input"
              />
              <button
                type="button"
                onClick={() => setManuais((v) => v.filter((_, j) => j !== i))}
                aria-label="Remover policial"
                className="rounded-md border border-border px-2 text-xs text-muted-foreground"
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <Field label="Unidade">
          <input value={unidade} onChange={(e) => setUnidade(e.target.value)} className="input" />
        </Field>
        <Field label="Relato">
          <textarea value={relato} onChange={(e) => setRelato(e.target.value)} rows={4} className="input" />
        </Field>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <button
            onClick={onClose}
            disabled={m.isPending}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            Cancelar
          </button>
          <button
            disabled={selecionados.length + manuaisValidos.length === 0 || !relato.trim() || m.isPending}
            onClick={() => m.mutate()}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {m.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {m.isPending ? "Gerando..." : "Confirmar Geração"}
          </button>
        </div>
        <style>{`.input{background:var(--input);border:1px solid var(--border);border-radius:6px;padding:.5rem .7rem;font-size:.9rem;color:var(--foreground);width:100%}`}</style>
      </div>
    </Modal>
  );
}

function ConfirmarExclusaoDialog({
  id,
  numero,
  onDone,
  onClose,
}: {
  id: string;
  numero: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const excluirFn = useServerFn(excluirPdo);
  const m = useMutation({
    mutationFn: () => excluirFn({ data: { id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pdos"] });
      toast.success(`${numero} excluído.`);
      onDone();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro ao excluir PDO."),
  });
  return (
    <Modal title="Excluir PDO" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p>
          Deseja realmente excluir <strong>{numero}</strong>? Esta ação é irreversível.
        </p>
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            disabled={m.isPending}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            Cancelar
          </button>
          <button
            onClick={() => m.mutate()}
            disabled={m.isPending}
            className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-xs text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {m.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {m.isPending ? "Excluindo..." : "Excluir"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <div className="flex items-center justify-between">
        <h4 className="font-serif text-sm">{title}</h4>
        {action}
      </div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1">{children}</div>
      <style>{`.input{background:var(--input);border:1px solid var(--border);border-radius:6px;padding:.5rem .7rem;font-size:.9rem;color:var(--foreground);width:100%}`}</style>
    </label>
  );
}

function Info({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{k}</div>
      <div>{children}</div>
    </div>
  );
}
