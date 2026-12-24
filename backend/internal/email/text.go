package email

import (
	"fmt"
	"strings"
)

// The words of the two mails and of the stop page, in the five languages of the apps.

type words struct {
	rtl bool
	// unread and chats pick the plural form for n.
	unread, chats func(n int) string
	open          string
	why, stop     string
	testSubject   string
	testLine      string
	codeSubject   string
	code          string // %s: the code
	codeHelp      string
	stopTitle     string
	stopAsk       string
	stopButton    string
	stopDone      string
	stopInvalid   string
}

// forms picks one of one, few (nil: many) and many by the rule of the language.
func forms(one, many string) func(int) string {
	return func(n int) string {
		if n == 1 {
			return one
		}
		return fmt.Sprintf(many, n)
	}
}

func russian(one, few, many string) func(int) string {
	return func(n int) string {
		switch {
		case n%10 == 1 && n%100 != 11:
			return fmt.Sprintf(one, n)
		case n%10 >= 2 && n%10 <= 4 && (n%100 < 12 || n%100 > 14):
			return fmt.Sprintf(few, n)
		}
		return fmt.Sprintf(many, n)
	}
}

func arabic(one, two, few, many string) func(int) string {
	return func(n int) string {
		switch {
		case n == 1:
			return one
		case n == 2:
			return two
		case n%100 >= 3 && n%100 <= 10:
			return fmt.Sprintf(few, n)
		}
		return fmt.Sprintf(many, n)
	}
}

var languages = map[string]words{
	"en": {
		unread: forms("You have 1 unread message", "You have %d unread messages"),
		chats:  forms("In 1 chat.", "In %d chats."),
		open:   "Open Cove", why: "You get this because email alerts are on for your account.", stop: "Stop these emails",
		testSubject: "Test email from Cove", testLine: "Your mail server settings work.",
		codeSubject: "Your Cove confirmation code", code: "Your code is %s",
		codeHelp:  "It works for 10 minutes. If you did not ask for it, you can ignore this email.",
		stopTitle: "Email alerts", stopAsk: "Stop emails about unread messages?", stopButton: "Stop emails",
		stopDone: "Done. You will not get these emails any more.", stopInvalid: "This link does not work any more.",
	},
	"fa": {
		rtl:    true,
		unread: forms("یک پیام خوانده\u200cنشده دارید", "%d پیام خوانده\u200cنشده دارید"),
		chats:  forms("در یک گفتگو.", "در %d گفتگو."),
		open:   "باز کردن Cove", why: "این ایمیل را می\u200cگیرید چون هشدار ایمیلی برای حساب شما روشن است.", stop: "توقف این ایمیل\u200cها",
		testSubject: "ایمیل آزمایشی از Cove", testLine: "تنظیمات سرور ایمیل شما کار می\u200cکند.",
		codeSubject: "کد تأیید Cove", code: "کد شما %s است",
		codeHelp:  "این کد ۱۰ دقیقه کار می\u200cکند. اگر آن را نخواسته\u200cاید، این ایمیل را نادیده بگیرید.",
		stopTitle: "هشدارهای ایمیلی", stopAsk: "ایمیل\u200cهای مربوط به پیام\u200cهای خوانده\u200cنشده متوقف شود؟", stopButton: "توقف ایمیل\u200cها",
		stopDone: "انجام شد. دیگر این ایمیل\u200cها را نمی\u200cگیرید.", stopInvalid: "این پیوند دیگر کار نمی\u200cکند.",
	},
	"ar": {
		rtl:    true,
		unread: arabic("لديك رسالة واحدة غير مقروءة", "لديك رسالتان غير مقروءتين", "لديك %d رسائل غير مقروءة", "لديك %d رسالة غير مقروءة"),
		chats:  arabic("في محادثة واحدة.", "في محادثتين.", "في %d محادثات.", "في %d محادثة."),
		open:   "فتح Cove", why: "تصلك هذه الرسالة لأن تنبيهات البريد مفعّلة لحسابك.", stop: "إيقاف هذه الرسائل",
		testSubject: "رسالة تجريبية من Cove", testLine: "إعدادات خادم البريد تعمل.",
		codeSubject: "رمز التأكيد من Cove", code: "رمزك هو %s",
		codeHelp:  "يعمل لمدة 10 دقائق. إن لم تطلبه فتجاهل هذه الرسالة.",
		stopTitle: "تنبيهات البريد", stopAsk: "إيقاف رسائل البريد عن الرسائل غير المقروءة؟", stopButton: "إيقاف الرسائل",
		stopDone: "تم. لن تصلك هذه الرسائل بعد الآن.", stopInvalid: "هذا الرابط لم يعد يعمل.",
	},
	"ru": {
		unread: russian("У вас %d непрочитанное сообщение", "У вас %d непрочитанных сообщения", "У вас %d непрочитанных сообщений"),
		chats:  russian("В %d чате.", "В %d чатах.", "В %d чатах."),
		open:   "Открыть Cove", why: "Вы получили это письмо, потому что у вас включены уведомления по почте.", stop: "Отписаться",
		testSubject: "Проверочное письмо от Cove", testLine: "Настройки почтового сервера работают.",
		codeSubject: "Код подтверждения Cove", code: "Ваш код: %s",
		codeHelp:  "Он действует 10 минут. Если вы его не запрашивали, не обращайте внимания на это письмо.",
		stopTitle: "Уведомления по почте", stopAsk: "Отключить письма о непрочитанных сообщениях?", stopButton: "Отключить",
		stopDone: "Готово. Эти письма больше не будут приходить.", stopInvalid: "Эта ссылка больше не работает.",
	},
	"tr": {
		unread: forms("1 okunmamış mesajınız var", "%d okunmamış mesajınız var"),
		chats:  forms("1 sohbette.", "%d sohbette."),
		open:   "Cove'u aç", why: "Hesabınızda e-posta uyarıları açık olduğu için bunu alıyorsunuz.", stop: "Bu e-postaları durdur",
		testSubject: "Cove deneme e-postası", testLine: "Posta sunucusu ayarlarınız çalışıyor.",
		codeSubject: "Cove doğrulama kodunuz", code: "Kodunuz: %s",
		codeHelp:  "10 dakika geçerlidir. Siz istemediyseniz bu e-postayı yok sayın.",
		stopTitle: "E-posta uyarıları", stopAsk: "Okunmamış mesaj e-postaları durdurulsun mu?", stopButton: "Durdur",
		stopDone: "Tamam. Artık bu e-postaları almayacaksınız.", stopInvalid: "Bu bağlantı artık çalışmıyor.",
	},
}

// Language picks a supported language from a language tag or an Accept-Language header, "en" otherwise.
func Language(tags string) string {
	for _, tag := range strings.Split(tags, ",") {
		tag, _, _ = strings.Cut(strings.TrimSpace(tag), ";")
		tag, _, _ = strings.Cut(strings.ToLower(tag), "-")
		if _, ok := languages[tag]; ok {
			return tag
		}
	}
	return "en"
}

func wordsFor(lang string) words {
	if w, ok := languages[lang]; ok {
		return w
	}
	return languages["en"]
}

// StopWords is the text of the page behind the stop link.
type StopWords struct {
	RTL                               bool
	Title, Ask, Button, Done, Invalid string
}

// StopPageWords returns it in a language.
func StopPageWords(lang string) StopWords {
	w := wordsFor(lang)
	return StopWords{RTL: w.rtl, Title: w.stopTitle, Ask: w.stopAsk, Button: w.stopButton, Done: w.stopDone, Invalid: w.stopInvalid}
}
