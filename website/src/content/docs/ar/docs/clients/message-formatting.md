---
title: تنسيق الرسائل
description: الخط العريض والمائل وكتل الشيفرة الملوّنة والمعادلات الرياضية في رسائل Cove، مع القائمة الكاملة للأوامر الرياضية المدعومة.
---

تستخدم الرسائل صيغة Markdown مبسّطة. تعمل بالطريقة نفسها على الويب وسطح المكتب وأندرويد، وتستخدم البوتات الصيغة نفسها.

اضغط زر **التنسيق** (أيقونة `</>`) بجانب مربع الرسالة. يعرض أشهر الأمثلة، ويُظهر بجانب كل مثال شكله النهائي.

## النص

| ما تكتبه | ما يظهر |
| --- | --- |
| `**عريض**` | **عريض** |
| `*مائل*` | *مائل* |
| `~~مشطوب~~` | ~~مشطوب~~ |
| `` `شيفرة` `` | `شيفرة` |
| `> اقتباس` | اقتباس بخط على الجانب |
| `[النص](https://example.com)` | رابط |

تتحول عناوين الويب العادية إلى روابط تلقائيًا. لا يُعرض HTML الخام أبدًا على أنه HTML.

## كتل الشيفرة

ضع ثلاث علامات اقتباس عكسية في سطر وحدها، ثم اللغة، ثم الشيفرة، ثم ثلاث علامات أخرى للإغلاق:

````text
```python
def greet(name):
    return f"Hello, {name}"
```
````

تُلوَّن الشيفرة بحسب اللغة: للكلمات المفتاحية والنصوص والتعليقات والأرقام والأنواع ألوانها الخاصة، وتتبع الألوان السمة الفاتحة أو الداكنة. الكتلة التي لا تحدد لغة بعد العلامات تُعرض كشيفرة عادية بلا ألوان.

هذه اللغات تُلوَّن. يمكنك كتابة أي اسم من العمود الثاني بعد العلامات:

| اللغة | الأسماء المقبولة |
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

أي اسم لغة آخر يحصل أيضًا على تلوين عام يعتمد على الكلمات المفتاحية الشائعة والنصوص والتعليقات والأرقام.

في زاوية كل كتلة زر **نسخ الشيفرة**. الكتلة التي تزيد على 15 سطرًا تظهر مطوية على أول 15 سطرًا، ويفتح زر **عرض الكل** تحتها بقية الأسطر.

## المعادلات الرياضية

اكتب المعادلة بين علامتي دولار. الزوج الواحد يعرضها ضمن السطر، في وسط الجملة:

```text
المساحة تساوي $\pi r^2$ والجذر يساوي $\sqrt{b^2-4ac}$.
```

الزوج المضاعف يعرضها كبيرة في سطر مستقل:

```text
$$\frac{-b \pm \sqrt{b^2-4ac}}{2a}$$
```

يمكن أيضًا كتابة المعادلة المستقلة على عدة أسطر، بوضع `$$` في أول سطر وفي آخر سطر. أما المعادلة ضمن السطر فيجب أن تبقى في سطر واحد.

### علامة الدولار والأسعار

لا تُفهم الأسعار على أنها معادلات. في جملة مثل «سعره $5 و$10» تبقى علامتا الدولار نصًا، لأن علامة الإغلاق لا يليها رقم أبدًا، والمعادلة التي تبدأ برقم لا تحتوي على مسافات.

لتبقى علامة الدولار علامة دولار، ضع قبلها شرطة مائلة عكسية: `\$`. وداخل المعادلة تعني `\$` علامة الدولار أيضًا.

### الأوامر المدعومة

تستخدم المعادلات مجموعة جزئية من LaTeX. الحروف والأرقام والرموز `+ - = < > / ( ) [ ] | , ; : ! .` تعمل كما هي. أقصى طول للمعادلة 2000 حرف.

| المجموعة | الأوامر |
| --- | --- |
| الكسور والجذور | `\frac{a}{b}`, `\dfrac`, `\tfrac`, `\binom{n}{k}`, `\sqrt{x}`, `\sqrt[3]{x}` |
| الأسس والأدلّة | `x^2`, `x_i`, `x_i^2`, `x^{n+1}`, `f'` (علامة الشَّرطة العلوية), `\limits`, `\nolimits` |
| الأقواس | `\left( ... \right)` with `(`, `)`, `[`, `]`, `\{`, `\}`, `|`, `\|`, `\langle`, `\rangle`, `\lfloor`, `\rfloor`, `\lceil`, `\rceil`, و`.` إذا لم تُرد قوسًا في ذلك الجانب |
| العوامل الكبيرة | `\sum`, `\prod`, `\coprod`, `\int`, `\iint`, `\iiint`, `\oint`, `\bigcup`, `\bigcap`, `\bigoplus`, `\bigotimes`; تُكتب الحدود في `_` و`^` |
| الدوال | `\sin`, `\cos`, `\tan`, `\cot`, `\sec`, `\csc`, `\arcsin`, `\arccos`, `\arctan`, `\sinh`, `\cosh`, `\tanh`, `\log`, `\ln`, `\lg`, `\exp`, `\det`, `\dim`, `\deg`, `\ker`, `\hom`, `\arg`, `\gcd`, `\lim`, `\limsup`, `\liminf`, `\max`, `\min`, `\sup`, `\inf`, `\Pr`, `\bmod`, `\operatorname{name}` |
| المصفوفات والحالات | `\begin{matrix}`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix` and `cases`, يفصل `&` بين الأعمدة و`\\` بين الصفوف، ويُغلق بـ `\end{...}` |
| علامات التمييز | `\hat`, `\widehat`, `\bar`, `\overline`, `\underline`, `\vec`, `\overrightarrow`, `\dot`, `\ddot`, `\tilde`, `\widetilde` |
| الحروف اليونانية | `\alpha`, `\beta`, `\gamma`, `\delta`, `\epsilon`, `\varepsilon`, `\zeta`, `\eta`, `\theta`, `\vartheta`, `\iota`, `\kappa`, `\lambda`, `\mu`, `\nu`, `\xi`, `\pi`, `\varpi`, `\rho`, `\varrho`, `\sigma`, `\varsigma`, `\tau`, `\upsilon`, `\phi`, `\varphi`, `\chi`, `\psi`, `\omega`, and the capitals `\Gamma`, `\Delta`, `\Theta`, `\Lambda`, `\Xi`, `\Pi`, `\Sigma`, `\Upsilon`, `\Phi`, `\Psi`, `\Omega` |
| العوامل والعلاقات | `\pm`, `\mp`, `\times`, `\div`, `\cdot`, `\ast`, `\star`, `\circ`, `\bullet`, `\oplus`, `\otimes`, `\le`, `\leq`, `\ge`, `\geq`, `\ne`, `\neq`, `\approx`, `\equiv`, `\sim`, `\simeq`, `\cong`, `\propto`, `\ll`, `\gg`, `\lt`, `\gt`, `\mid`, `\parallel`, `\perp`, `\angle` |
| الأسهم | `\to`, `\rightarrow`, `\leftarrow`, `\gets`, `\leftrightarrow`, `\Rightarrow`, `\Leftarrow`, `\Leftrightarrow`, `\implies`, `\iff`, `\mapsto`, `\uparrow`, `\downarrow` |
| المجموعات والمنطق | `\in`, `\notin`, `\ni`, `\subset`, `\subseteq`, `\supset`, `\supseteq`, `\cup`, `\cap`, `\setminus`, `\emptyset`, `\varnothing`, `\forall`, `\exists`, `\neg`, `\lnot`, `\land`, `\wedge`, `\lor`, `\vee`, `\therefore`, `\because` |
| رموز أخرى | `\infty`, `\partial`, `\nabla`, `\prime`, `\hbar`, `\ell`, `\aleph`, `\Re`, `\Im`, `\degree`, `\ldots`, `\dots`, `\cdots`, `\vdots`, `\ddots`, `\lbrace`, `\rbrace`, `\vert`, `\Vert`, `\colon` |
| النص | `\text{words}`, `\mbox{words}`, `\textnormal{words}` |
| الخطوط | `\mathbf`, `\boldsymbol`, `\textbf`, `\mathrm`, `\textrm`, `\mathit`, `\textit`, `\mathcal` (يظهر مائلًا), `\mathbb` (مثل `\mathbb{R}`), `\mathsf`, `\mathtt` |
| المسافات | `\,`, `\:`, `\;`, `\!`, `\ `, `~`, `\quad`, `\qquad` |
| الرموز المهرّبة | `\{`, `\}`, `\%`, `\&`, `\#`, `\_`, `\$` |

تُقبل `\displaystyle` و`\textstyle` و`\scriptstyle` لكن لا تأثير لها.

### ما لا يُدعم

- `align` و`array` و`equation` وبقية البيئات غير المصفوفات و`cases` المذكورة أعلاه
- `\color` و`\textcolor`
- `\overbrace` و`\underbrace`
- `\newcommand` و`\def` وبقية الماكرو
- الحزم و`\usepackage`

إذا احتوت المعادلة على شيء غير مدعوم أو على خطأ مثل قوس غير مغلق، فلن يعرض Cove رسالة خطأ. تُعرض المعادلة بنصها المصدري بنمط الشيفرة، ليتمكن القرّاء من قراءتها.

## البوتات

تستخدم البوتات الصيغة نفسها، بما فيها تلوين الشيفرة والمعادلات. ويمكن للبوت أيضًا إرسال نص عادي بلا تنسيق. راجع الحقل `format` في [الرسائل والأزرار](../../api/bots/).
