/**
 * LaTeX Math Parser — chuyển đổi công thức LaTeX sang Microsoft Word Equation (OMML)
 * Hỗ trợ đầy đủ công thức Toán học, Vật lí, Hóa học phổ thông Việt Nam:
 * - Phân số (\frac, \dfrac, \tfrac), căn thức (\sqrt, \sqrt[n])
 * - Mũ / chỉ số chuẩn theo đúng ký tự/cụm cơ sở (không gộp nhầm cả cụm đứng trước như ax^2 -> (ax)^2)
 * - Tổng / tích phân / giới hạn (\sum, \int, \prod, \lim) không tạo hộp rỗng placeholder ⬚
 * - Hệ phương trình (\begin{cases}), ma trận (\begin{pmatrix}, \begin{bmatrix}), align/aligned
 * - Công thức Hóa học (\ce{...}, \xrightarrow{...}, \rightleftharpoons)
 * - Đầy đủ ký hiệu Hy Lạp, tập hợp, logic, hình học, mũi tên, ngoặc co giãn (\left...\right)
 */

import {
  Math as DocxMath,
  MathRun,
  MathFraction,
  MathSuperScript,
  MathSubScript,
  MathSubSuperScript,
  MathRadical,
  MathRoundBrackets,
  MathSquareBrackets,
  MathCurlyBrackets,
  MathAngledBrackets,
  MathFunction,
} from 'docx';

export type MathComponent =
  | InstanceType<typeof MathRun>
  | InstanceType<typeof MathFraction>
  | InstanceType<typeof MathSuperScript>
  | InstanceType<typeof MathSubScript>
  | InstanceType<typeof MathSubSuperScript>
  | InstanceType<typeof MathRadical>
  | InstanceType<typeof MathRoundBrackets>
  | InstanceType<typeof MathSquareBrackets>
  | InstanceType<typeof MathCurlyBrackets>
  | InstanceType<typeof MathAngledBrackets>
  | InstanceType<typeof MathFunction>;

const SYMBOL_MAP: Record<string, string> = {
  // Chữ cái Hy Lạp
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ',
  epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ',
  sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
  phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ',
  Epsilon: 'Ε', Zeta: 'Ζ', Eta: 'Η', Theta: 'Θ',
  Iota: 'Ι', Kappa: 'Κ', Lambda: 'Λ', Mu: 'Μ',
  Nu: 'Ν', Xi: 'Ξ', Pi: 'Π', Rho: 'Ρ',
  Sigma: 'Σ', Tau: 'Τ', Upsilon: 'Υ', Phi: 'Φ',
  Chi: 'Χ', Psi: 'Ψ', Omega: 'Ω',

  // Toán tử & so sánh
  pm: '±', mp: '∓', times: '×', div: '÷',
  cdot: '·', cdotp: '·', ast: '∗', star: '⋆', bullet: '•',
  leq: '≤', le: '≤', leqslant: '≤',
  geq: '≥', ge: '≥', geqslant: '≥',
  neq: '≠', ne: '≠', approx: '≈', equiv: '≡',
  sim: '∼', simeq: '≃', cong: '≅', propto: '∝',
  doteq: '≐', ll: '≪', gg: '≫', prec: '≺', succ: '≻',

  // Tập hợp & logic
  subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇',
  subsetneq: '⊊', supsetneq: '⊋',
  in: '∈', notin: '∉', ni: '∋',
  cap: '∩', cup: '∪', setminus: '∖', backslash: '\\',
  emptyset: '∅', varnothing: '∅',
  forall: '∀', exists: '∃', nexists: '∄',
  wedge: '∧', land: '∧', vee: '∨', lor: '∨', neg: '¬', lnot: '¬',
  mid: '|', vert: '|', lvert: '|', rvert: '|',
  Vert: '∥', lVert: '∥', rVert: '∥',

  // Mũi tên & Hóa học
  to: '→', rightarrow: '→', longrightarrow: '⟶',
  leftarrow: '←', longleftarrow: '⟵',
  Rightarrow: '⇒', Longrightarrow: '⟹', implies: '⇒',
  Leftarrow: '⇐', Longleftarrow: '⟸',
  leftrightarrow: '↔', longleftrightarrow: '⟷',
  Leftrightarrow: '⇔', Longleftrightarrow: '⟺', iff: '⇔',
  mapsto: '↦', uparrow: '↑', downarrow: '↓',
  Uparrow: '⇑', Downarrow: '⇓',
  nearrow: '↗', searrow: '↘',
  rightleftharpoons: '⇌', leftrightharpoons: '⇋',

  // Hình học & ký hiệu đặc biệt
  infty: '∞', partial: '∂', nabla: '∇',
  angle: '∠', measuredangle: '∡',
  triangle: '△', bigtriangleup: '△', square: '□',
  perp: '⊥', parallel: '∥',
  therefore: '∴', because: '∵',
  prime: '′', circ: '°', degree: '°',
  ell: 'ℓ', hbar: 'ℏ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ',
  oplus: '⊕', otimes: '⊗', odot: '⊙',
  langle: '⟨', rangle: '⟩',
  lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
  colon: ':',
  dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',

  // Khoảng cách & ký tự thoát
  quad: '  ', qquad: '    ', enspace: ' ', thinspace: ' ',
  medspace: ' ', thickspace: ' ',
  ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' ',
  '%': '%', '$': '$', '&': '&', '_': '_', '#': '#',
};

const FUNCTION_COMMANDS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'log', 'ln', 'lg', 'exp', 'min', 'max', 'sup', 'inf',
  'det', 'gcd', 'lcm', 'dim', 'ker', 'arg', 'Pr', 'deg',
  'mod', 'bmod',
]);

const IGNORED_COMMANDS = new Set([
  'displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle',
  'limits', 'nolimits', 'rm', 'bf', 'it', 'sf', 'tt', 'cal',
  'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr',
  'biggl', 'biggr', 'Biggl', 'Biggr', 'mathstrut', 'strut',
  'nonumber', 'notag', 'allowbreak',
]);

function extractGroup(latex: string, pos: number): { content: string; newPos: number } {
  if (pos >= latex.length) return { content: '', newPos: pos };
  if (latex[pos] !== '{') {
    // Nếu là 1 lệnh đơn như \alpha, lấy trọn lệnh làm đối số (ví dụ x^\alpha hoặc \frac\pi2)
    if (latex[pos] === '\\') {
      let end = pos + 1;
      if (end < latex.length && /[a-zA-Z]/.test(latex[end])) {
        while (end < latex.length && /[a-zA-Z]/.test(latex[end])) end++;
      } else if (end < latex.length) {
        end++;
      }
      return { content: latex.slice(pos, end), newPos: end };
    }
    return { content: latex[pos], newPos: pos + 1 };
  }

  let depth = 0;
  const start = pos + 1;
  let i = pos;

  while (i < latex.length) {
    if (latex[i] === '\\' && i + 1 < latex.length) {
      i += 2;
      continue;
    }
    if (latex[i] === '{') depth++;
    else if (latex[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: latex.substring(start, i), newPos: i + 1 };
      }
    }
    i++;
  }

  return { content: latex.substring(start), newPos: latex.length };
}

function extractOptionalGroup(latex: string, pos: number): { content: string | null; newPos: number } {
  if (pos >= latex.length || latex[pos] !== '[') {
    return { content: null, newPos: pos };
  }

  let depth = 0;
  const start = pos + 1;
  let i = pos;

  while (i < latex.length) {
    if (latex[i] === '[') depth++;
    else if (latex[i] === ']') {
      depth--;
      if (depth === 0) {
        return { content: latex.substring(start, i), newPos: i + 1 };
      }
    }
    i++;
  }

  return { content: null, newPos: pos };
}

function skipSpaces(latex: string, pos: number): number {
  while (pos < latex.length && /\s/.test(latex[pos])) pos++;
  return pos;
}

function extractDelimiter(latex: string, pos: number): { delimiter: string; newPos: number } {
  pos = skipSpaces(latex, pos);
  if (pos >= latex.length) return { delimiter: '', newPos: pos };

  if (latex[pos] !== '\\') {
    return { delimiter: latex[pos], newPos: pos + 1 };
  }

  pos++;
  let command = '';
  if (/[a-zA-Z]/.test(latex[pos] || '')) {
    while (pos < latex.length && /[a-zA-Z]/.test(latex[pos])) {
      command += latex[pos++];
    }
  } else if (pos < latex.length) {
    command = latex[pos++];
  }

  const delimiters: Record<string, string> = {
    '{': '{', '}': '}', '|': '|',
    vert: '|', lvert: '|', rvert: '|',
    Vert: '∥', lVert: '∥', rVert: '∥',
    langle: '⟨', rangle: '⟩',
    lfloor: '⌊', rfloor: '⌋',
    lceil: '⌈', rceil: '⌉',
  };
  return { delimiter: delimiters[command] || command, newPos: pos };
}

/**
 * Chuyển nhanh cú pháp mhchem \ce{...} thành LaTeX toán tiêu chuẩn.
 * VD: \ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O} -> H_{2}SO_{4} + 2NaOH \rightarrow Na_{2}SO_{4} + 2H_{2}O
 */
function convertChemicalFormula(ce: string): string {
  return ce
    .replace(/<=>/g, ' \\rightleftharpoons ')
    .replace(/->/g, ' \\rightarrow ')
    .replace(/<-/g, ' \\leftarrow ')
    .replace(/\(\s*g\s*\)/g, '(k)')
    .replace(/([A-Za-z)\]])(\d+)/g, '$1_{$2}');
}

/**
 * Tách đúng phần cơ sở (base) cho mũ `^` hoặc chỉ số `_` từ textBuffer / components.
 * Sửa lỗi gộp nhầm cả cụm đứng trước (ví dụ `ax^2` chỉ lấy `x`, `10^6` lấy `10`, `(x+1)^2` lấy `(x+1)`).
 */
function popScriptBase(
  components: MathComponent[],
  getTextBuffer: () => string,
  setTextBuffer: (next: string) => void
): MathComponent[] {
  const buf = getTextBuffer();
  if (buf.length > 0) {
    const trimmedRight = buf.replace(/[ \t]+$/, '');
    if (trimmedRight.length > 0) {
      const lastChar = trimmedRight[trimmedRight.length - 1];

      // 1. Nếu kết thúc bằng cụm ngoặc (...) hoặc [...] nằm trọn trong textBuffer -> lấy cả cụm ngoặc làm base
      if (lastChar === ')' || lastChar === ']') {
        const openChar = lastChar === ')' ? '(' : '[';
        let depth = 0;
        let openIdx = -1;
        for (let i = trimmedRight.length - 1; i >= 0; i--) {
          if (trimmedRight[i] === lastChar) depth++;
          else if (trimmedRight[i] === openChar) {
            depth--;
            if (depth === 0) {
              openIdx = i;
              break;
            }
          }
        }
        if (openIdx !== -1) {
          const prefix = trimmedRight.slice(0, openIdx);
          const baseStr = trimmedRight.slice(openIdx);
          if (prefix) components.push(new MathRun(prefix));
          setTextBuffer('');
          return [new MathRun(baseStr)];
        }
      }

      // 2. Nếu kết thúc bằng số (ví dụ `10^3`, ` + 2^n`) -> lấy đúng cụm chữ số cuối
      const numMatch = trimmedRight.match(/^(.*?)(\d+)$/);
      if (numMatch) {
        if (numMatch[1]) components.push(new MathRun(numMatch[1]));
        setTextBuffer('');
        return [new MathRun(numMatch[2])];
      }

      // 3. Mặc định: chỉ lấy đúng 1 ký tự cuối cùng (ví dụ `ax^2` -> đẩy `a`, lấy `x`; ` + x_1` -> đẩy ` + `, lấy `x`)
      const prefix = trimmedRight.slice(0, -1);
      const baseChar = trimmedRight.slice(-1);
      if (prefix) components.push(new MathRun(prefix));
      setTextBuffer('');
      return [new MathRun(baseChar)];
    }

    // textBuffer chỉ chứa khoảng trắng -> đẩy ra rồi pop từ components
    components.push(new MathRun(buf));
    setTextBuffer('');
  }

  const popped = components.pop();
  return popped ? [popped] : [new MathRun('')];
}

function parseLimits(latex: string, pos: number): {
  sub: MathComponent[] | null;
  sup: MathComponent[] | null;
  newPos: number;
} {
  let sub: MathComponent[] | null = null;
  let sup: MathComponent[] | null = null;

  for (let i = 0; i < 2; i++) {
    pos = skipSpaces(latex, pos);
    // Bỏ qua \limits / \nolimits nếu nằm ngay trước _ hoặc ^
    if (latex.startsWith('\\limits', pos)) {
      pos += 7;
      pos = skipSpaces(latex, pos);
    } else if (latex.startsWith('\\nolimits', pos)) {
      pos += 9;
      pos = skipSpaces(latex, pos);
    }

    if (pos < latex.length && latex[pos] === '_') {
      pos++;
      pos = skipSpaces(latex, pos);
      const g = extractGroup(latex, pos);
      pos = g.newPos;
      sub = parseLatexToMathComponents(g.content);
    } else if (pos < latex.length && latex[pos] === '^') {
      pos++;
      pos = skipSpaces(latex, pos);
      const g = extractGroup(latex, pos);
      pos = g.newPos;
      sup = parseLatexToMathComponents(g.content);
    }
  }

  return { sub, sup, newPos: pos };
}

function attachLimitsToSymbol(
  symbol: string,
  sub: MathComponent[] | null,
  sup: MathComponent[] | null
): MathComponent {
  const base = [new MathRun(symbol)];
  if (sub && sup) {
    return new MathSubSuperScript({
      children: base,
      subScript: sub,
      superScript: sup,
    });
  }
  if (sub) {
    return new MathSubScript({ children: base, subScript: sub });
  }
  if (sup) {
    return new MathSuperScript({ children: base, superScript: sup });
  }
  return new MathRun(symbol);
}

export function parseLatexToMathComponents(latex: string): MathComponent[] {
  const components: MathComponent[] = [];
  let pos = 0;
  let textBuffer = '';

  function flushText() {
    if (textBuffer) {
      components.push(new MathRun(textBuffer));
      textBuffer = '';
    }
  }

  while (pos < latex.length) {
    const ch = latex[pos];

    // Xử lý lệnh bắt đầu bằng \
    if (ch === '\\') {
      pos++;
      if (pos >= latex.length) break;

      let cmd = '';
      if (/[a-zA-Z]/.test(latex[pos])) {
        while (pos < latex.length && /[a-zA-Z]/.test(latex[pos])) {
          cmd += latex[pos];
          pos++;
        }
      } else {
        cmd = latex[pos];
        pos++;
      }

      if (IGNORED_COMMANDS.has(cmd)) {
        continue;
      }

      switch (cmd) {
        case 'frac':
        case 'dfrac':
        case 'tfrac':
        case 'cfrac': {
          flushText();
          pos = skipSpaces(latex, pos);
          const num = extractGroup(latex, pos);
          pos = skipSpaces(latex, num.newPos);
          const den = extractGroup(latex, pos);
          pos = den.newPos;
          const numComp = parseLatexToMathComponents(num.content);
          const denComp = parseLatexToMathComponents(den.content);
          components.push(
            new MathFraction({
              numerator: numComp.length > 0 ? numComp : [new MathRun('')],
              denominator: denComp.length > 0 ? denComp : [new MathRun('')],
            })
          );
          break;
        }

        case 'binom':
        case 'dbinom':
        case 'tbinom': {
          flushText();
          pos = skipSpaces(latex, pos);
          const top = extractGroup(latex, pos);
          pos = skipSpaces(latex, top.newPos);
          const bot = extractGroup(latex, pos);
          pos = bot.newPos;
          components.push(
            new MathSubSuperScript({
              children: [new MathRun('C')],
              subScript: parseLatexToMathComponents(top.content),
              superScript: parseLatexToMathComponents(bot.content),
            })
          );
          break;
        }

        case 'sqrt': {
          flushText();
          pos = skipSpaces(latex, pos);
          const degree = extractOptionalGroup(latex, pos);
          pos = skipSpaces(latex, degree.newPos);
          const radicand = extractGroup(latex, pos);
          pos = radicand.newPos;
          const radChildren = parseLatexToMathComponents(radicand.content);
          if (degree.content) {
            components.push(
              new MathRadical({
                children: radChildren.length > 0 ? radChildren : [new MathRun('')],
                degree: parseLatexToMathComponents(degree.content),
              })
            );
          } else {
            components.push(
              new MathRadical({
                children: radChildren.length > 0 ? radChildren : [new MathRun('')],
              })
            );
          }
          break;
        }

        case 'sum':
        case 'int':
        case 'iint':
        case 'iiint':
        case 'oint':
        case 'prod': {
          flushText();
          const symbolMap: Record<string, string> = {
            sum: '∑',
            int: '∫',
            iint: '∬',
            iiint: '∭',
            oint: '∮',
            prod: '∏',
          };
          const limits = parseLimits(latex, pos);
          pos = limits.newPos;
          components.push(attachLimitsToSymbol(symbolMap[cmd], limits.sub, limits.sup));
          break;
        }

        case 'lim': {
          flushText();
          const limResult = parseLimits(latex, pos);
          pos = limResult.newPos;
          const limName: MathComponent[] = [new MathRun('lim')];
          if (limResult.sub) {
            components.push(
              new MathSubScript({
                children: limName,
                subScript: limResult.sub,
              })
            );
          } else {
            components.push(
              new MathFunction({
                name: limName,
                children: [new MathRun(' ')],
              })
            );
          }
          break;
        }

        case 'text':
        case 'mbox':
        case 'hbox':
        case 'textrm':
        case 'textsf':
        case 'texttt': {
          flushText();
          pos = skipSpaces(latex, pos);
          const textContent = extractGroup(latex, pos);
          pos = textContent.newPos;
          components.push(new MathRun(textContent.content));
          break;
        }

        case 'ce': {
          flushText();
          pos = skipSpaces(latex, pos);
          const chem = extractGroup(latex, pos);
          pos = chem.newPos;
          components.push(...parseLatexToMathComponents(convertChemicalFormula(chem.content)));
          break;
        }

        case 'xrightarrow':
        case 'xleftarrow':
        case 'xrightleftharpoons': {
          flushText();
          pos = skipSpaces(latex, pos);
          const below = extractOptionalGroup(latex, pos);
          pos = skipSpaces(latex, below.newPos);
          const above = extractGroup(latex, pos);
          pos = above.newPos;
          const arrowSym =
            cmd === 'xleftarrow' ? '←' : cmd === 'xrightleftharpoons' ? '⇌' : '→';
          const supComp = above.content ? parseLatexToMathComponents(above.content) : null;
          const subComp = below.content ? parseLatexToMathComponents(below.content) : null;
          components.push(attachLimitsToSymbol(arrowSym, subComp, supComp));
          break;
        }

        case 'overset':
        case 'stackrel': {
          flushText();
          pos = skipSpaces(latex, pos);
          const top = extractGroup(latex, pos);
          pos = skipSpaces(latex, top.newPos);
          const base = extractGroup(latex, pos);
          pos = base.newPos;
          const baseComp = parseLatexToMathComponents(base.content);
          const topComp = parseLatexToMathComponents(top.content);
          components.push(
            new MathSuperScript({
              children: baseComp.length > 0 ? baseComp : [new MathRun('')],
              superScript: topComp.length > 0 ? topComp : [new MathRun('')],
            })
          );
          break;
        }

        case 'underset': {
          flushText();
          pos = skipSpaces(latex, pos);
          const bot = extractGroup(latex, pos);
          pos = skipSpaces(latex, bot.newPos);
          const base = extractGroup(latex, pos);
          pos = base.newPos;
          const baseComp = parseLatexToMathComponents(base.content);
          const botComp = parseLatexToMathComponents(bot.content);
          components.push(
            new MathSubScript({
              children: baseComp.length > 0 ? baseComp : [new MathRun('')],
              subScript: botComp.length > 0 ? botComp : [new MathRun('')],
            })
          );
          break;
        }

        case 'mathrm':
        case 'mathbf':
        case 'mathit':
        case 'mathsf':
        case 'mathtt':
        case 'boldsymbol':
        case 'bm':
        case 'operatorname':
        case 'textbf':
        case 'textit':
        case 'boxed':
        case 'underline':
        case 'pmod': {
          flushText();
          pos = skipSpaces(latex, pos);
          const inner = extractGroup(latex, pos);
          pos = inner.newPos;
          if (cmd === 'pmod') {
            components.push(
              new MathRoundBrackets({
                children: [new MathRun('mod '), ...parseLatexToMathComponents(inner.content)],
              })
            );
          } else {
            components.push(...parseLatexToMathComponents(inner.content));
          }
          break;
        }

        case 'color':
        case 'hspace':
        case 'vspace':
        case 'phantom': {
          pos = skipSpaces(latex, pos);
          const skipped = extractGroup(latex, pos);
          pos = skipped.newPos;
          break;
        }

        case 'textcolor': {
          flushText();
          pos = skipSpaces(latex, pos);
          const colorArg = extractGroup(latex, pos);
          pos = skipSpaces(latex, colorArg.newPos);
          const contentArg = extractGroup(latex, pos);
          pos = contentArg.newPos;
          components.push(...parseLatexToMathComponents(contentArg.content));
          break;
        }

        case 'mathbb':
        case 'mathcal':
        case 'mathfrak': {
          flushText();
          pos = skipSpaces(latex, pos);
          const alphabetContent = extractGroup(latex, pos);
          pos = alphabetContent.newPos;
          const doubleStruck: Record<string, string> = {
            N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ', H: 'ℍ', P: 'ℙ',
          };
          components.push(
            new MathRun(
              cmd === 'mathbb'
                ? doubleStruck[alphabetContent.content] || alphabetContent.content
                : alphabetContent.content
            )
          );
          break;
        }

        case 'vec':
        case 'overrightarrow':
        case 'hat':
        case 'widehat':
        case 'bar':
        case 'overline':
        case 'tilde':
        case 'widetilde':
        case 'dot':
        case 'ddot': {
          flushText();
          pos = skipSpaces(latex, pos);
          const accentContent = extractGroup(latex, pos);
          pos = accentContent.newPos;
          const accentCharMap: Record<string, string> = {
            vec: '\u20D7',
            overrightarrow: '\u20D7',
            hat: '\u0302',
            widehat: '\u0302',
            bar: '\u0305',
            overline: '\u0305',
            tilde: '\u0303',
            widetilde: '\u0303',
            dot: '\u0307',
            ddot: '\u0308',
          };
          const accent = accentCharMap[cmd] || '\u20D7';
          const rawChars = Array.from(accentContent.content.trim());
          // Chỉ gắn dấu tổ hợp trên từng ký tự với overline/bar; với vec/hat nhiều ký tự như AB đặt 1 lần sạch đẹp
          let rendered: string;
          if (rawChars.length <= 1 || cmd === 'bar' || cmd === 'overline') {
            rendered = rawChars.map((c) => `${c}${accent}`).join('');
          } else {
            rendered = `${rawChars.join('')}${accent}`;
          }
          components.push(new MathRun(rendered));
          break;
        }

        case 'left': {
          flushText();
          const leftDelimiter = extractDelimiter(latex, pos);
          const leftBracket = leftDelimiter.delimiter || '(';
          pos = leftDelimiter.newPos;

          let depth = 1;
          const innerStart = pos;
          let matchedRight = false;
          while (pos < latex.length && depth > 0) {
            if (latex.substring(pos, pos + 5) === '\\left') {
              depth++;
              pos += 5;
            } else if (latex.substring(pos, pos + 6) === '\\right') {
              depth--;
              if (depth === 0) {
                matchedRight = true;
                const innerContent = latex.substring(innerStart, pos);
                pos += 6;
                const rightDelimiter = extractDelimiter(latex, pos);
                const rightBracket = rightDelimiter.delimiter;
                pos = rightDelimiter.newPos;

                const innerComponents = parseLatexToMathComponents(innerContent);
                const safeInner = innerComponents.length > 0 ? innerComponents : [new MathRun('')];

                if (
                  leftBracket === '|' ||
                  leftBracket === '∥' ||
                  leftBracket === '.' ||
                  rightBracket === '|' ||
                  rightBracket === '∥' ||
                  rightBracket === '.'
                ) {
                  if (leftBracket !== '.') components.push(new MathRun(leftBracket));
                  components.push(...safeInner);
                  if (rightBracket && rightBracket !== '.') components.push(new MathRun(rightBracket));
                } else if (leftBracket === '(' && rightBracket === ')') {
                  components.push(new MathRoundBrackets({ children: safeInner }));
                } else if (leftBracket === '[' && rightBracket === ']') {
                  components.push(new MathSquareBrackets({ children: safeInner }));
                } else if (leftBracket === '{' && rightBracket === '}') {
                  components.push(new MathCurlyBrackets({ children: safeInner }));
                } else if (leftBracket === '⟨' && rightBracket === '⟩') {
                  components.push(new MathAngledBrackets({ children: safeInner }));
                } else {
                  // Trường hợp nửa khoảng như [a; b) hoặc (a; b] -> giữ đúng từng dấu ngoặc trái/phải!
                  components.push(new MathRun(leftBracket));
                  components.push(...safeInner);
                  if (rightBracket) components.push(new MathRun(rightBracket));
                }
                break;
              }
            } else {
              pos++;
            }
          }
          if (!matchedRight) {
            if (leftBracket !== '.') components.push(new MathRun(leftBracket));
            components.push(...parseLatexToMathComponents(latex.substring(innerStart)));
            pos = latex.length;
          }
          break;
        }

        case 'right': {
          // Trường hợp \right bị lẻ không có \left tương ứng
          const rightDel = extractDelimiter(latex, pos);
          pos = rightDel.newPos;
          if (rightDel.delimiter && rightDel.delimiter !== '.') {
            textBuffer += rightDel.delimiter;
          }
          break;
        }

        case 'not': {
          pos = skipSpaces(latex, pos);
          if (latex[pos] === '=') {
            flushText();
            components.push(new MathRun('≠'));
            pos++;
          } else if (latex.startsWith('\\in', pos)) {
            flushText();
            components.push(new MathRun('∉'));
            pos += 3;
          } else if (latex.startsWith('\\subset', pos)) {
            flushText();
            components.push(new MathRun('⊄'));
            pos += 7;
          } else {
            textBuffer += '¬';
          }
          break;
        }

        case '{': {
          textBuffer += '{';
          break;
        }
        case '}': {
          textBuffer += '}';
          break;
        }
        case '\\': {
          textBuffer += '; ';
          break;
        }

        default: {
          if (FUNCTION_COMMANDS.has(cmd)) {
            flushText();
            components.push(new MathRun(cmd));
          } else if (SYMBOL_MAP[cmd] !== undefined) {
            flushText();
            components.push(new MathRun(SYMBOL_MAP[cmd]));
          } else {
            // Lệnh lạ: tránh in dấu \ thô xấu xí trừ khi cần
            flushText();
            components.push(new MathRun(cmd));
          }
          break;
        }
      }
      continue;
    }

    // Mũ (Superscript)
    if (ch === '^') {
      const baseChildren = popScriptBase(
        components,
        () => textBuffer,
        (next) => {
          textBuffer = next;
        }
      );
      pos++;
      pos = skipSpaces(latex, pos);
      const sup = extractGroup(latex, pos);
      pos = sup.newPos;

      pos = skipSpaces(latex, pos);
      if (pos < latex.length && latex[pos] === '_') {
        pos++;
        pos = skipSpaces(latex, pos);
        const sub = extractGroup(latex, pos);
        pos = sub.newPos;

        components.push(
          new MathSubSuperScript({
            children: baseChildren,
            superScript: parseLatexToMathComponents(sup.content),
            subScript: parseLatexToMathComponents(sub.content),
          })
        );
      } else {
        components.push(
          new MathSuperScript({
            children: baseChildren,
            superScript: parseLatexToMathComponents(sup.content),
          })
        );
      }
      continue;
    }

    // Chỉ số dưới (Subscript)
    if (ch === '_') {
      const baseChildren = popScriptBase(
        components,
        () => textBuffer,
        (next) => {
          textBuffer = next;
        }
      );
      pos++;
      pos = skipSpaces(latex, pos);
      const sub = extractGroup(latex, pos);
      pos = sub.newPos;

      pos = skipSpaces(latex, pos);
      if (pos < latex.length && latex[pos] === '^') {
        pos++;
        pos = skipSpaces(latex, pos);
        const sup = extractGroup(latex, pos);
        pos = sup.newPos;

        components.push(
          new MathSubSuperScript({
            children: baseChildren,
            superScript: parseLatexToMathComponents(sup.content),
            subScript: parseLatexToMathComponents(sub.content),
          })
        );
      } else {
        components.push(
          new MathSubScript({
            children: baseChildren,
            subScript: parseLatexToMathComponents(sub.content),
          })
        );
      }
      continue;
    }

    // Nhóm ngoặc nhọn { ... }
    if (ch === '{') {
      flushText();
      const grp = extractGroup(latex, pos);
      pos = grp.newPos;
      const inner = parseLatexToMathComponents(grp.content);
      components.push(...inner);
      continue;
    }

    // Dấu ' (đạo hàm f'(x))
    if (ch === "'") {
      textBuffer += '′';
      pos++;
      continue;
    }

    textBuffer += ch;
    pos++;
  }

  flushText();
  return components;
}

/**
 * Chuẩn hóa các môi trường LaTeX nhiều dòng (cases, aligned, matrix...) trước khi chuyển sang OMML.
 */
function preprocessLatexEnvironments(latex: string): string {
  return latex
    // Hệ phương trình / hàm rẽ nhánh: giữ dấu ngoặc nhọn mở `{`
    .replace(/\\begin\{cases\}([\s\S]*?)\\end\{cases\}/g, (_, body: string) => {
      const cleaned = body
        .replace(/\\\\/g, '; ')
        .replace(/&/g, ' ')
        .trim();
      return `\\left\\{ ${cleaned} \\right.`;
    })
    .replace(/\\begin\{pmatrix\}([\s\S]*?)\\end\{pmatrix\}/g, (_, body: string) => {
      const cleaned = body.replace(/\\\\/g, '; ').replace(/&/g, ', ').trim();
      return `\\left( ${cleaned} \\right)`;
    })
    .replace(/\\begin\{bmatrix\}([\s\S]*?)\\end\{bmatrix\}/g, (_, body: string) => {
      const cleaned = body.replace(/\\\\/g, '; ').replace(/&/g, ', ').trim();
      return `\\left[ ${cleaned} \\right]`;
    })
    .replace(/\\begin\{vmatrix\}([\s\S]*?)\\end\{vmatrix\}/g, (_, body: string) => {
      const cleaned = body.replace(/\\\\/g, '; ').replace(/&/g, ', ').trim();
      return `\\left| ${cleaned} \\right|`;
    })
    .replace(/\\begin\{array\}(?:\{[^{}]*\})?/g, '')
    .replace(/\\end\{array\}/g, '')
    .replace(/\\begin\{(?:aligned|align|gather|split|equation|matrix|Bmatrix|Vmatrix)\*?\}/g, '')
    .replace(/\\end\{(?:aligned|align|gather|split|equation|matrix|Bmatrix|Vmatrix)\*?\}/g, '')
    .replace(/\\\\/g, '; ')
    .replace(/&/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function createMathFromLatex(latex: string): InstanceType<typeof DocxMath> {
  const normalized = preprocessLatexEnvironments(latex || '');
  const components = parseLatexToMathComponents(normalized);
  return new DocxMath({
    children: components.length > 0 ? components : [new MathRun('')],
  });
}
