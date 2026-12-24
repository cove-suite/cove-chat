---
title: Formatting messages
description: Bold, italic, code blocks with colours and maths in Cove messages, with the full list of supported maths commands.
---

Messages use a small Markdown syntax. It works the same on web, desktop and Android, and bots use the same syntax.

Open **Settings**, then **Formatting**, to see the most common examples. It shows each one next to how it will look.

## Text

| You type | You get |
| --- | --- |
| `**bold**` | **bold** |
| `*italic*` | *italic* |
| `~~strikethrough~~` | ~~strikethrough~~ |
| `++underline++` | <u>underline</u> |
| `\|\|hidden\|\|` | hidden text |
| `` `code` `` | `code` |
| `> quote` | a quote, with a bar on the side |
| `[label](https://example.com)` | a link |

Plain web addresses become links by themselves. Raw HTML is never shown as HTML.

The marks can be placed inside each other. Underline and hidden text stay on one line, and their marks sit at the edge of a word, so `C++` or `x || y` stay as you typed them.

## Hidden text

Hidden text is covered until someone taps it, or selects it with the keyboard and presses Enter or Space. One tap uncovers every hidden part of that message, only for the person who tapped, until they leave the chat. While it is covered it cannot be copied, its links do not open and get no preview, and screen readers only say "Hidden text". The chat list, notifications, replies, pinned messages, search results and reminders never show it. **Copy text** on a message copies it as it was written.

## The formatting bar

Select some text in the message box and a bar appears with bold, italic, underline, strikethrough, hidden, code, link and quote. On the web and desktop it floats above the selection; on Android it is a row above the message box. A pressed button is on; press it again to remove that style. It also works while you edit a message and in Whisper chats.

On a keyboard you can use these shortcuts (Cmd instead of Ctrl on a Mac):

| Shortcut | Style |
| --- | --- |
| Ctrl+B | bold |
| Ctrl+I | italic |
| Ctrl+U | underline |
| Ctrl+Shift+X | strikethrough |
| Ctrl+Shift+P | hidden |
| Ctrl+E | code |
| Ctrl+K | link |

A link can point to a web address (http or https) or an email address (mailto).

## Code blocks

Put three backticks on a line of their own, add the language, then the code, then three backticks again:

````text
```python
def greet(name):
    return f"Hello, {name}"
```
````

The code is coloured by language: keywords, strings, comments, numbers and types each get their own colour, and the colours follow your light or dark theme. A block with no language after the backticks is shown in plain code style, without colours.

These languages are coloured. Any of the names in the second column works after the backticks:

| Language | Names you can use |
| --- | --- |
| JavaScript and TypeScript | `js`, `jsx`, `ts`, `tsx`, `javascript`, `typescript`, `node` |
| Python | `python`, `py` |
| Go | `go`, `golang` |
| Rust | `rust`, `rs` |
| Java | `java` |
| Kotlin | `kotlin`, `kt` |
| C and C++ | `c`, `cpp`, `c++`, `h`, `hpp` |
| C# | `csharp`, `cs`, `c#` |
| Swift | `swift` |
| SQL | `sql`, `mysql`, `postgres`, `sqlite` |
| Shell | `bash`, `sh`, `shell`, `zsh` |
| JSON | `json` |
| YAML | `yaml`, `yml` |
| HTML and XML | `html`, `xml`, `svg` |
| CSS | `css`, `scss`, `less` |

Any other language name still gets colours, from a general set of common keywords, strings, comments and numbers.

Each block has a **Copy code** button in its top corner. A block longer than 15 lines is shown folded to its first 15 lines, with a **Show all** button under it that opens the rest.

## Maths

Write a formula between dollar signs. A single pair is inline, in the middle of a sentence:

```text
The area is $\pi r^2$ and the root is $\sqrt{b^2-4ac}$.
```

A double pair is shown large, on its own lines:

```text
$$\frac{-b \pm \sqrt{b^2-4ac}}{2a}$$
```

A display formula can also be written over several lines, with `$$` on the first and last line. An inline formula must stay on one line.

### Dollar signs and prices

Prices are not mistaken for maths. In "it costs $5 and $10" both dollar signs stay as text, because a closing dollar sign is never followed by a digit and a formula starting with a digit does not contain spaces.

To write a dollar sign that must stay a dollar sign, put a backslash before it: `\$`. Inside a formula, `\$` is a dollar sign too.

### Supported commands

The maths uses a subset of LaTeX. Letters, digits and `+ - = < > / ( ) [ ] | , ; : ! .` work as they are. A formula can be up to 2,000 characters long.

| Group | Commands |
| --- | --- |
| Fractions and roots | `\frac{a}{b}`, `\dfrac`, `\tfrac`, `\binom{n}{k}`, `\sqrt{x}`, `\sqrt[3]{x}` |
| Scripts | `x^2`, `x_i`, `x_i^2`, `x^{n+1}`, `f'` (a prime), `\limits`, `\nolimits` |
| Brackets | `\left( ... \right)` with `(`, `)`, `[`, `]`, `\{`, `\}`, `|`, `\|`, `\langle`, `\rangle`, `\lfloor`, `\rfloor`, `\lceil`, `\rceil`, and `.` for no bracket |
| Big operators | `\sum`, `\prod`, `\coprod`, `\int`, `\iint`, `\iiint`, `\oint`, `\bigcup`, `\bigcap`, `\bigoplus`, `\bigotimes`; limits go in `_` and `^` |
| Functions | `\sin`, `\cos`, `\tan`, `\cot`, `\sec`, `\csc`, `\arcsin`, `\arccos`, `\arctan`, `\sinh`, `\cosh`, `\tanh`, `\log`, `\ln`, `\lg`, `\exp`, `\det`, `\dim`, `\deg`, `\ker`, `\hom`, `\arg`, `\gcd`, `\lim`, `\limsup`, `\liminf`, `\max`, `\min`, `\sup`, `\inf`, `\Pr`, `\bmod`, `\operatorname{name}` |
| Matrices and cases | `\begin{matrix}`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix` and `cases`, with `&` between columns, `\\` between rows and `\end{...}` to close |
| Accents | `\hat`, `\widehat`, `\bar`, `\overline`, `\underline`, `\vec`, `\overrightarrow`, `\dot`, `\ddot`, `\tilde`, `\widetilde` |
| Greek letters | `\alpha`, `\beta`, `\gamma`, `\delta`, `\epsilon`, `\varepsilon`, `\zeta`, `\eta`, `\theta`, `\vartheta`, `\iota`, `\kappa`, `\lambda`, `\mu`, `\nu`, `\xi`, `\pi`, `\varpi`, `\rho`, `\varrho`, `\sigma`, `\varsigma`, `\tau`, `\upsilon`, `\phi`, `\varphi`, `\chi`, `\psi`, `\omega`, and the capitals `\Gamma`, `\Delta`, `\Theta`, `\Lambda`, `\Xi`, `\Pi`, `\Sigma`, `\Upsilon`, `\Phi`, `\Psi`, `\Omega` |
| Operators and relations | `\pm`, `\mp`, `\times`, `\div`, `\cdot`, `\ast`, `\star`, `\circ`, `\bullet`, `\oplus`, `\otimes`, `\le`, `\leq`, `\ge`, `\geq`, `\ne`, `\neq`, `\approx`, `\equiv`, `\sim`, `\simeq`, `\cong`, `\propto`, `\ll`, `\gg`, `\lt`, `\gt`, `\mid`, `\parallel`, `\perp`, `\angle` |
| Arrows | `\to`, `\rightarrow`, `\leftarrow`, `\gets`, `\leftrightarrow`, `\Rightarrow`, `\Leftarrow`, `\Leftrightarrow`, `\implies`, `\iff`, `\mapsto`, `\uparrow`, `\downarrow` |
| Sets and logic | `\in`, `\notin`, `\ni`, `\subset`, `\subseteq`, `\supset`, `\supseteq`, `\cup`, `\cap`, `\setminus`, `\emptyset`, `\varnothing`, `\forall`, `\exists`, `\neg`, `\lnot`, `\land`, `\wedge`, `\lor`, `\vee`, `\therefore`, `\because` |
| Other symbols | `\infty`, `\partial`, `\nabla`, `\prime`, `\hbar`, `\ell`, `\aleph`, `\Re`, `\Im`, `\degree`, `\ldots`, `\dots`, `\cdots`, `\vdots`, `\ddots`, `\lbrace`, `\rbrace`, `\vert`, `\Vert`, `\colon` |
| Text | `\text{words}`, `\mbox{words}`, `\textnormal{words}` |
| Fonts | `\mathbf`, `\boldsymbol`, `\textbf`, `\mathrm`, `\textrm`, `\mathit`, `\textit`, `\mathcal` (shown in italic), `\mathbb` (for example `\mathbb{R}`), `\mathsf`, `\mathtt` |
| Spacing | `\,`, `\:`, `\;`, `\!`, `\ `, `~`, `\quad`, `\qquad` |
| Escaped characters | `\{`, `\}`, `\%`, `\&`, `\#`, `\_`, `\$` |

`\displaystyle`, `\textstyle` and `\scriptstyle` are accepted and have no effect.

### What is not supported

- `align`, `array`, `equation` and other environments besides the matrices and `cases` above
- `\color` and `\textcolor`
- `\overbrace` and `\underbrace`
- `\newcommand`, `\def` and other macros
- packages and `\usepackage`

When a formula uses something that is not supported, or has a mistake such as a missing brace, Cove does not show an error. The formula is shown as its source text in code style, so the people reading it can still read it.

## Bots

Bots use the same syntax, including colours and maths. A bot can send plain text with no formatting instead. See the `format` field in [Messages and buttons](../../api/bots/#7-messages-and-buttons).
