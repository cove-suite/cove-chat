---
title: Mesajları biçimlendirme
description: Cove mesajlarında kalın, italik, renkli kod blokları ve matematik; desteklenen matematik komutlarının tam listesiyle.
---

Mesajlarda küçük bir Markdown söz dizimi kullanılır. Web, masaüstü ve Android'de aynı çalışır; botlar da aynı söz dizimini kullanır.

En sık kullanılan örnekleri görmek için **Ayarlar**'ı, ardından **Biçimlendirme**'yi açın. Her örneğin yanında nasıl görüneceği gösterilir.

## Metin

| Yazdığınız | Gördüğünüz |
| --- | --- |
| `**kalın**` | **kalın** |
| `*italik*` | *italik* |
| `~~üstü çizili~~` | ~~üstü çizili~~ |
| `++altı çizili++` | <u>altı çizili</u> |
| `\|\|gizli\|\|` | gizli metin |
| `` `kod` `` | `kod` |
| `> alıntı` | yan çizgili bir alıntı |
| `[etiket](https://example.com)` | bir bağlantı |

Düz web adresleri kendiliğinden bağlantı olur. Ham HTML hiçbir zaman HTML olarak gösterilmez.

Bu işaretler iç içe kullanılabilir. Altı çizili ve gizli metin tek satırda kalır, işaretleri de kelimenin kenarında durur; bu yüzden `C++` ya da `x || y` yazdığınız gibi kalır.

## Gizli metin

Gizli metin, biri ona dokunana ya da klavyeyle üzerine gelip Enter veya Boşluk tuşuna basana kadar kapalı kalır. Tek dokunuş o mesajdaki bütün gizli bölümleri, yalnızca dokunan kişi için, sohbetten çıkana kadar açar. Kapalıyken kopyalanamaz, içindeki bağlantılar açılmaz ve önizleme almaz, ekran okuyucu da yalnızca "Gizli metin" der. Sohbet listesi, bildirimler, yanıtlar, sabitlenen mesajlar, arama sonuçları ve hatırlatıcılar onu hiçbir zaman göstermez. Mesajdaki **Metni kopyala** mesajı yazıldığı gibi kopyalar.

## Biçimlendirme çubuğu

Mesaj kutusunda bir metin seçtiğinizde kalın, italik, altı çizili, üstü çizili, gizli, kod, bağlantı ve alıntı düğmelerinin olduğu bir çubuk çıkar. Web ve masaüstünde seçimin üzerinde durur, Android'de ise mesaj kutusunun üstünde bir satırdır. Basılı düğme o biçimin açık olduğunu gösterir; kaldırmak için tekrar basın. Mesaj düzenlerken ve Whisper sohbetlerinde de çalışır.

Klavyede şu kısayolları kullanabilirsiniz (Mac'te Ctrl yerine Cmd):

| Kısayol | Biçim |
| --- | --- |
| Ctrl+B | kalın |
| Ctrl+I | italik |
| Ctrl+U | altı çizili |
| Ctrl+Shift+X | üstü çizili |
| Ctrl+Shift+P | gizli |
| Ctrl+E | kod |
| Ctrl+K | bağlantı |

Bağlantı bir web adresine (http veya https) ya da bir e-posta adresine (mailto) gidebilir.

## Kod blokları

Ayrı bir satıra üç ters tırnak koyun, dili ekleyin, ardından kodu yazıp yine üç ters tırnakla kapatın:

````text
```python
def greet(name):
    return f"Hello, {name}"
```
````

Kod dile göre renklendirilir: anahtar sözcükler, metinler, yorumlar, sayılar ve türler kendi renklerini alır; renkler açık veya koyu temanıza uyar. Ters tırnaklardan sonra dil yazılmayan blok renksiz, düz kod stilinde gösterilir.

Şu diller renklendirilir. Ters tırnaklardan sonra ikinci sütundaki adlardan herhangi biri kullanılabilir:

| Dil | Kullanabileceğiniz adlar |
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

Başka bir dil adı yazarsanız da yaygın anahtar sözcüklerden, metinlerden, yorumlardan ve sayılardan oluşan genel bir renklendirme uygulanır.

Her bloğun köşesinde bir **Kodu kopyala** düğmesi vardır. 15 satırdan uzun bir blok ilk 15 satırıyla katlanmış görünür; altındaki **Tümünü göster** düğmesi kalanını açar.

## Matematik

Formülü dolar işaretlerinin arasına yazın. Tek çift, cümlenin ortasında satır içi formül verir:

```text
Alan $\pi r^2$, kök ise $\sqrt{b^2-4ac}$ olur.
```

Çift dolar işareti formülü büyük ve ayrı satırda gösterir:

```text
$$\frac{-b \pm \sqrt{b^2-4ac}}{2a}$$
```

Ayrı satırdaki formül, ilk ve son satıra `$$` konarak birkaç satıra da yazılabilir. Satır içi formül tek satırda kalmalıdır.

### Dolar işaretleri ve fiyatlar

Fiyatlar matematikle karıştırılmaz. "Fiyatı $5 ve $10" gibi bir cümlede iki dolar işareti de metin olarak kalır; çünkü kapanış dolar işaretinden sonra rakam gelmez ve rakamla başlayan bir formülün içinde boşluk bulunmaz.

Dolar işaretinin dolar işareti olarak kalmasını istiyorsanız önüne ters eğik çizgi koyun: `\$`. Formülün içinde `\$` de dolar işareti demektir.

### Desteklenen komutlar

Matematik, LaTeX'in bir alt kümesini kullanır. Harfler, rakamlar ve `+ - = < > / ( ) [ ] | , ; : ! .` olduğu gibi çalışır. Bir formül en fazla 2.000 karakter olabilir.

| Grup | Komutlar |
| --- | --- |
| Kesirler ve kökler | `\frac{a}{b}`, `\dfrac`, `\tfrac`, `\binom{n}{k}`, `\sqrt{x}`, `\sqrt[3]{x}` |
| Üst ve alt simgeler | `x^2`, `x_i`, `x_i^2`, `x^{n+1}`, `f'` (üs işareti (prime)), `\limits`, `\nolimits` |
| Parantezler | `\left( ... \right)` with `(`, `)`, `[`, `]`, `\{`, `\}`, `|`, `\|`, `\langle`, `\rangle`, `\lfloor`, `\rfloor`, `\lceil`, `\rceil`, ve o tarafta parantez istemiyorsanız `.` |
| Büyük operatörler | `\sum`, `\prod`, `\coprod`, `\int`, `\iint`, `\iiint`, `\oint`, `\bigcup`, `\bigcap`, `\bigoplus`, `\bigotimes`; sınırlar `_` ve `^` içine yazılır |
| Fonksiyonlar | `\sin`, `\cos`, `\tan`, `\cot`, `\sec`, `\csc`, `\arcsin`, `\arccos`, `\arctan`, `\sinh`, `\cosh`, `\tanh`, `\log`, `\ln`, `\lg`, `\exp`, `\det`, `\dim`, `\deg`, `\ker`, `\hom`, `\arg`, `\gcd`, `\lim`, `\limsup`, `\liminf`, `\max`, `\min`, `\sup`, `\inf`, `\Pr`, `\bmod`, `\operatorname{name}` |
| Matrisler ve durumlar | `\begin{matrix}`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix` and `cases`, sütunlar `&` ile, satırlar `\\` ile ayrılır, `\end{...}` ile kapatılır |
| Vurgu işaretleri | `\hat`, `\widehat`, `\bar`, `\overline`, `\underline`, `\vec`, `\overrightarrow`, `\dot`, `\ddot`, `\tilde`, `\widetilde` |
| Yunan harfleri | `\alpha`, `\beta`, `\gamma`, `\delta`, `\epsilon`, `\varepsilon`, `\zeta`, `\eta`, `\theta`, `\vartheta`, `\iota`, `\kappa`, `\lambda`, `\mu`, `\nu`, `\xi`, `\pi`, `\varpi`, `\rho`, `\varrho`, `\sigma`, `\varsigma`, `\tau`, `\upsilon`, `\phi`, `\varphi`, `\chi`, `\psi`, `\omega`, and the capitals `\Gamma`, `\Delta`, `\Theta`, `\Lambda`, `\Xi`, `\Pi`, `\Sigma`, `\Upsilon`, `\Phi`, `\Psi`, `\Omega` |
| Operatörler ve ilişkiler | `\pm`, `\mp`, `\times`, `\div`, `\cdot`, `\ast`, `\star`, `\circ`, `\bullet`, `\oplus`, `\otimes`, `\le`, `\leq`, `\ge`, `\geq`, `\ne`, `\neq`, `\approx`, `\equiv`, `\sim`, `\simeq`, `\cong`, `\propto`, `\ll`, `\gg`, `\lt`, `\gt`, `\mid`, `\parallel`, `\perp`, `\angle` |
| Oklar | `\to`, `\rightarrow`, `\leftarrow`, `\gets`, `\leftrightarrow`, `\Rightarrow`, `\Leftarrow`, `\Leftrightarrow`, `\implies`, `\iff`, `\mapsto`, `\uparrow`, `\downarrow` |
| Kümeler ve mantık | `\in`, `\notin`, `\ni`, `\subset`, `\subseteq`, `\supset`, `\supseteq`, `\cup`, `\cap`, `\setminus`, `\emptyset`, `\varnothing`, `\forall`, `\exists`, `\neg`, `\lnot`, `\land`, `\wedge`, `\lor`, `\vee`, `\therefore`, `\because` |
| Diğer simgeler | `\infty`, `\partial`, `\nabla`, `\prime`, `\hbar`, `\ell`, `\aleph`, `\Re`, `\Im`, `\degree`, `\ldots`, `\dots`, `\cdots`, `\vdots`, `\ddots`, `\lbrace`, `\rbrace`, `\vert`, `\Vert`, `\colon` |
| Metin | `\text{words}`, `\mbox{words}`, `\textnormal{words}` |
| Yazı tipleri | `\mathbf`, `\boldsymbol`, `\textbf`, `\mathrm`, `\textrm`, `\mathit`, `\textit`, `\mathcal` (italik gösterilir), `\mathbb` (örneğin `\mathbb{R}`), `\mathsf`, `\mathtt` |
| Boşluklar | `\,`, `\:`, `\;`, `\!`, `\ `, `~`, `\quad`, `\qquad` |
| Kaçışlı karakterler | `\{`, `\}`, `\%`, `\&`, `\#`, `\_`, `\$` |

`\displaystyle`, `\textstyle` ve `\scriptstyle` kabul edilir ama bir etkisi yoktur.

### Desteklenmeyenler

- `align`, `array`, `equation` ve yukarıdaki matrisler ile `cases` dışındaki ortamlar
- `\color` ve `\textcolor`
- `\overbrace` ve `\underbrace`
- `\newcommand`, `\def` ve diğer makrolar
- paketler ve `\usepackage`

Bir formülde desteklenmeyen bir şey varsa ya da eksik bir parantez gibi bir hata varsa Cove hata göstermez. Formül, kod stilinde kaynak metni olarak gösterilir; böylece okuyanlar yine de okuyabilir.

## Botlar

Botlar renklendirme ve matematik dahil aynı söz dizimini kullanır. Bir bot biçimlendirmesiz düz metin de gönderebilir. Bkz. [Mesajlar ve düğmeler](../../api/bots/) bölümündeki `format` alanı.
