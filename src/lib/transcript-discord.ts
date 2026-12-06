/**
 * Leitura de transcripts de tickets do Discord (arquivo .html gerado pelo
 * bot com "discord-html-transcripts"). Extrai servidor, canal e mensagens
 * (autor, cargo, horário, texto, resposta e embeds) para guardar junto do
 * arquivo original e reproduzir nos autos em PDF.
 *
 * Só lê o HTML como dados (DOMParser não executa scripts). Emojis, ícones e
 * botões são descartados.
 */

export interface CampoEmbed {
  nome: string;
  valor: string;
}

export interface MensagemTicket {
  autor: string;
  cargo: string | null;
  bot: boolean;
  /** ISO 8601. */
  data: string | null;
  texto: string;
  resposta: { autor: string; trecho: string } | null;
  embeds: Array<{ titulo: string | null; descricao: string | null; campos: CampoEmbed[] }>;
  sistema: boolean;
}

export interface TranscricaoTicket {
  servidor: string | null;
  canal: string | null;
  mensagens: MensagemTicket[];
}

interface Perfil {
  author?: string;
  roleName?: string;
  bot?: boolean;
}

/** Extrai o objeto `profiles` do script `window.$discordMessage = {profiles: {...}}`. */
function lerPerfis(html: string): Record<string, Perfil> {
  const i = html.indexOf("$discordMessage");
  if (i < 0) return {};
  const j = html.indexOf("profiles", i);
  const ini = html.indexOf("{", j);
  if (j < 0 || ini < 0) return {};
  let nivel = 0;
  let emTexto = false;
  for (let k = ini; k < html.length; k++) {
    const c = html[k];
    if (emTexto) {
      if (c === "\\") k++;
      else if (c === '"') emTexto = false;
      continue;
    }
    if (c === '"') emTexto = true;
    else if (c === "{") nivel++;
    else if (c === "}") {
      nivel--;
      if (nivel === 0) {
        try {
          return JSON.parse(html.slice(ini, k + 1)) as Record<string, Perfil>;
        } catch {
          return {};
        }
      }
    }
  }
  return {};
}

/** Remove enfeites que não fazem sentido no texto (ícones, marcações, invisíveis). */
export function limparTexto(t: string): string {
  return (
    t
      // Emoji personalizado colado como link: [DPM~1](https://cdn.discordapp.com/emojis/…)
      .replace(
        /\[[^\]\n]{0,60}\]\(\s*https?:\/\/(?:cdn|media)\.discordapp\.(?:com|net)\/emojis\/[^)\s]*\s*\)[ \t]*\|?[ \t]*/gi,
        "",
      )
      // Caracteres invisíveis usados para "esconder" menções.
      .replace(/[\u1CBC\u200B-\u200F\u2060\uFEFF\u3164\u115F\u1160]/g, "")
      // Marcações de título do Discord no início da linha.
      .replace(/^[ \t]*-#[ \t]+/gm, "")
      .replace(/^[ \t]*#{1,3}[ \t]+/gm, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Nome sem os enfeites iniciais ("✵✵✵ | Murilo Fenix - 40276" → "Murilo Fenix - 40276"). */
export function limparNome(nome: string | null | undefined): string {
  const t = (nome ?? "").replace(/[\u1CBC\u200B-\u200F\u2060\uFEFF]/g, "");
  // Corta tudo até a primeira letra ou dígito "comum" (inclui acentos).
  const m = t.match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9].*$/s);
  return (m ? m[0] : t).replace(/\s+/g, " ").trim();
}

/** Converte o conteúdo de um elemento em texto, respeitando <br> e menções. */
function textoDe(el: Element): string {
  let out = "";
  const visitar = (n: Node) => {
    if (n.nodeType === 3) {
      out += n.nodeValue ?? "";
      return;
    }
    if (n.nodeType !== 1) return;
    const e = n as Element;
    const tag = e.tagName.toLowerCase();
    if (tag === "br") {
      out += "\n";
      return;
    }
    if (tag === "discord-custom-emoji" || tag === "script" || tag === "style") return;
    if (tag === "discord-mention") {
      const nome = limparNome(e.textContent);
      out += nome ? `@${nome}` : "@(usuário)";
      return;
    }
    if (tag === "discord-quote") {
      const dentro = textoDe(e)
        .split("\n")
        .map((l) => (l.trim() ? `“${l.trim()}”` : l))
        .join("\n");
      out += `\n${dentro}\n`;
      return;
    }
    e.childNodes.forEach(visitar);
    if (tag === "div" || tag === "p") out += "\n";
  };
  el.childNodes.forEach(visitar);
  return out;
}

/** Lê o transcript. `parse` permite usar outro DOMParser (testes no servidor). */
export function lerTranscriptDiscord(
  html: string,
  parse: (html: string) => Document = (h) => new DOMParser().parseFromString(h, "text/html"),
): TranscricaoTicket {
  const doc = parse(html);
  const perfis = lerPerfis(html);
  const header = doc.querySelector("discord-header");
  const mensagens: MensagemTicket[] = [];

  doc.querySelectorAll("discord-message, discord-system-message").forEach((el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === "discord-system-message") {
      const texto = limparTexto(textoDe(el));
      if (texto) {
        mensagens.push({
          autor: "Sistema",
          cargo: null,
          bot: true,
          data: null,
          texto,
          resposta: null,
          embeds: [],
          sistema: true,
        });
      }
      return;
    }
    const perfil = perfis[el.getAttribute("profile") ?? ""] ?? {};
    const reply = el.querySelector(":scope > discord-reply");
    const resposta = reply
      ? {
          autor: limparNome(reply.getAttribute("author")),
          trecho: limparTexto(textoDe(reply))
            .replace(/\s-#\s/g, " ")
            .replace(/\s+/g, " ")
            .slice(0, 160),
        }
      : null;
    const embeds = Array.from(el.querySelectorAll(":scope > discord-embed")).map((em) => {
      const desc = em.querySelector("discord-embed-description");
      return {
        titulo: limparTexto(em.getAttribute("embed-title") ?? "") || null,
        descricao: desc ? limparTexto(textoDe(desc)) || null : null,
        campos: Array.from(em.querySelectorAll("discord-embed-field")).map((f) => ({
          nome: limparNome(f.getAttribute("field-title")),
          valor: limparTexto(textoDe(f)),
        })),
      };
    });
    // Texto da mensagem sem a resposta citada, embeds e botões.
    const copia = el.cloneNode(true) as Element;
    copia
      .querySelectorAll(
        ":scope > discord-reply, :scope > discord-embed, :scope > discord-attachments",
      )
      .forEach((x) => x.remove());
    const anexos = Array.from(el.querySelectorAll("discord-attachment"))
      .map((a) => a.getAttribute("alt") || a.getAttribute("url") || "")
      .filter(Boolean);
    let texto = limparTexto(textoDe(copia));
    if (anexos.length) texto += `${texto ? "\n" : ""}[Anexo: ${anexos.join("; ")}]`;
    mensagens.push({
      autor: limparNome(perfil.author) || "(desconhecido)",
      cargo: limparNome(perfil.roleName) || null,
      bot: !!perfil.bot,
      data: el.getAttribute("timestamp"),
      texto,
      resposta,
      embeds,
      sistema: false,
    });
  });

  return {
    servidor: header?.getAttribute("guild") ?? null,
    canal: header?.getAttribute("channel") ?? null,
    mensagens,
  };
}

/** É um transcript do Discord? */
export function pareceTranscriptDiscord(html: string): boolean {
  return /<discord-messages\b/i.test(html) && /<discord-message\b/i.test(html);
}
