/**
 * markdown.ts — Markdown MUY reducido → HTML, y de ahí al saneador.
 *
 * SEPARADO DE `sanear.ts` A PROPOSITO
 * ===========================================================================
 * Son dos responsabilidades distintas y conviene que se lean por separado:
 *
 *   sanear.ts    decide QUE HTML puede existir. Es la frontera de seguridad,
 *                y es el fichero que hay que releer entero cuando alguien
 *                toque la lista blanca.
 *   markdown.ts  decide que ESCRIBE quien usa el panel y cómo se convierte. Es comodidad
 *                de edición, y cambiarlo no puede abrir un agujero... siempre
 *                que su salida siga pasando por el saneador, que es lo que
 *                hace la última línea de `markdownASanado`.
 *
 * Esa dependencia va en UN SOLO SENTIDO: este fichero importa del saneador,
 * nunca al revés. Así el saneador se puede auditar sin leer esto.
 *
 * EL ORDEN DE LAS OPERACIONES ES LA PARTE IMPORTANTE
 * ---------------------------------------------------------------------------
 * Primero se convierte el Markdown a HTML y DESPUES se pasa todo por
 * `sanearHtml`. Nunca al revés, y nunca «escapar, convertir y des-escapar un
 * trocito», que es el fallo que abre la inyección. Así, si
 * el Markdown de quien lo usa trae HTML pegado de Word o un `<script>` copiado por
 * accidente, el saneador lo ve igual que cualquier otra entrada.
 */

import { sanearHtml } from './sanear';


/**
 * Markdown MUY reducido → HTML saneado. Para los recursos y las notas.
 *
 * Soporta lo que se usa de verdad: párrafos, `##`/`###`/`####`,
 * `**negrita**`, `*cursiva*`, listas, citas y enlaces. No es un Markdown
 * completo y no pretende serlo.
 *
 * EL ORDEN DE LAS OPERACIONES ES LA PARTE IMPORTANTE
 * ---------------------------------------------------------------------------
 * Primero se convierte el Markdown a HTML y DESPUES se pasa todo por
 * `sanearHtml`. Nunca al revés, y nunca «escapar, convertir y des-escapar un
 * trocito», que es el fallo que abre la inyección. Así, si el Markdown
 * trae HTML pegado de Word o un `<script>` copiado por accidente, el
 * saneador lo ve igual que cualquier otra entrada y lo trata igual.
 */
/*
 * ESCAPES. `\*`, `\[`, `\#`, `\-`, `\1.`… se ven tal cual y no forman
 * marcado. Sirven cuando un texto empieza por «1. » o lleva un asterisco
 * suelto que no es marcado. Cada carácter
 * escapado se cambia por uno del área privada de Unicode antes de buscar
 * marcado y se devuelve al final, ANTES del saneador. `<`, `>` (salvo al
 * principio de línea) y `&` no se escapan así: de ellos decide el saneador.
 */
const ESCAPABLES = '\\`*_[]()#+-.!>';
const PRIVADO = 0xe000;
const protegerEscapes = (s: string) =>
  s.replace(/\\([\\`*_[\]()#+\-.!>])/g, (_m, c: string) => String.fromCharCode(PRIVADO + ESCAPABLES.indexOf(c)));
const devolverEscapes = (s: string) => s.replace(/[-]/g, (c) => ESCAPABLES[c.charCodeAt(0) - PRIVADO] ?? '');

export function markdownASanado(md: unknown): string {
  const texto = protegerEscapes(String(md ?? '').replace(/\r\n?/g, '\n'));
  const bloques: string[] = [];

  for (const bruto of texto.split(/\n{2,}/)) {
    const bloque = bruto.trim();
    if (!bloque) continue;

    const cabecera = /^(#{2,4})\s+(.*)$/.exec(bloque);
    if (cabecera) {
      bloques.push(`<h${cabecera[1]!.length}>${enLinea(cabecera[2]!)}</h${cabecera[1]!.length}>`);
      continue;
    }

    const lineas = bloque.split('\n');
    if (lineas.every((l) => /^\s*[-*]\s+/.test(l))) {
      bloques.push(
        `<ul>${lineas.map((l) => `<li>${enLinea(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('')}</ul>`,
      );
      continue;
    }
    if (lineas.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      bloques.push(
        `<ol>${lineas.map((l) => `<li>${enLinea(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`,
      );
      continue;
    }
    if (lineas.every((l) => /^\s*>\s?/.test(l))) {
      bloques.push(`<blockquote><p>${enLinea(lineas.map((l) => l.replace(/^\s*>\s?/, '')).join(' '))}</p></blockquote>`);
      continue;
    }

    /* Párrafo. El salto de línea simple dentro de un párrafo se convierte en
       `<br>` AQUI, generando la etiqueta de verdad — no des-escapando una
       entidad. Así el `<br>` existe sin abrir el agujero. */
    bloques.push(`<p>${lineas.map((l) => enLinea(l)).join('<br>')}</p>`);
  }

  /* Y todo, sin excepción, por el saneador. */
  return sanearHtml(devolverEscapes(bloques.join('\n')));
}

/**
 * Markdown → texto plano . Quita las
 * MARCAS y deja lo demás como está: un texto sin marcado sale
 * idéntico, con sus saltos de línea.
 */
export function markdownATexto(md: unknown): string {
  const texto = protegerEscapes(String(md ?? '').replace(/\r\n?/g, '\n'));
  return devolverEscapes(
    texto
      .split('\n')
      .map((l) =>
        l
          .replace(/^#{2,4}\s+/, '')
          .replace(/^\s*>\s?/, '')
          .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1')
          .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
          .replace(/\*\*(.+?)\*\*/g, '$1')
          .replace(/(^|[^*])\*([^*]+)\*/g, '$1$2')
          .replace(/`([^`]+)`/g, '$1'),
      )
      .join('\n'),
  );
}

/** Marcado de línea: negrita, cursiva, código y enlaces. */
function enLinea(s: string): string {
  return s
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, u) => `<a href="${u}">${t}</a>`)
    /* `***x***` = negrita y cursiva; `**a *b* c**` = cursiva dentro de negrita
       (por eso la negrita es perezosa y no `[^*]+`). */
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}
