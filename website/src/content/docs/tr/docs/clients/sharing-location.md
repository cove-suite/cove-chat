---
title: Konum paylaşma
description: Bir sohbette yer, mevcut konum veya canlı konum gönderme; her cihazda izinlerin nasıl çalıştığı ve nelerin gizli kaldığı.
---

Sunucunuzdaki herhangi bir sohbette konum gönderebilirsiniz. Üç yolu vardır ve hepsi mesaj kutusunun yanındaki **+** menüsünden başlar: **Konum**'u seçin.

## Bir yer gönderme

1. Bir yer veya adres arayın ya da iğne istediğiniz yere gelene kadar haritayı sürükleyin.
2. **İşaretlenen yeri gönder**'i seçin.

Cove, iğnelediğiniz yeri mümkünse kendisi adlandırır (örneğin bir sokak veya bir simge yapı). Sohbettekiler adın ve varsa adresin yazılı olduğu küçük bir harita görür.

## Mevcut konumunuzu gönderme

**Mevcut konumumu gönder**'i seçin. Cihazınızdan konumu bir kez istenir ve mesajda o nokta, "Yaklaşık 20 m doğrulukla" gibi bir doğrulukla gösterilir. Sonraki hareketleriniz paylaşılmaz.

## Canlı konum paylaşma

Canlı konum, siz hareket ettikçe güncellenir. **Canlı konumumu paylaş**'ı seçin, sonra ne kadar süreceğini belirleyin:

- 15 dakika
- 1 saat
- 8 saat

Sohbetteki mesajda kalan süre ve en son ne zaman güncellendiği görünür. Erken bitirmek için kendi mesajınızdaki **Paylaşımı durdur**'a dokunun. Süre dolunca paylaşım kendiliğinden biter. Bittikten sonra mesaj, sohbette gri bir harita olarak, "Canlı konum sona erdi" yazısı ve son görülme saatiyle kalır.

Bilmeniz gerekenler:

- **Android**'de paylaşım sürerken telefonunuzda **Durdur** düğmeli bir bildirim durur. Cove arka plandayken paylaşım devam eder.
- **Web** ve **masaüstünde** Cove konumunuzu yalnızca açıkken gönderebilir. Sekmeyi veya uygulamayı açık tutun; aksi halde diğerleri konumunuzun durduğunu görür. Mesaj bunu size hatırlatır.
- Konum mesajı düzenlenemez. Yenisini gönderin ya da silin.
- Zamanlanmış bir mesajda yer veya mevcut konum gönderebilirsiniz, canlı konum gönderemezsiniz.

## Haritada aç

Her konumun altındaki **Haritada aç**, yeri bir harita uygulamasına aktarır. Web ve masaüstünde OpenStreetMap, Google Maps veya Apple Maps'i seçebilir ya da koordinatları kopyalayabilirsiniz. Android'de sistem, telefonunuzda kurulu harita uygulamalarını gösterir.

Sunucunuzda haritalar kapalıysa mesajda harita resmi olmadan koordinatlar ve **Haritada aç** görünür.

## Konum erişimine izin verme

Cove konumunuzu yalnızca **Mevcut konumumu gönder**'e dokunduğunuzda, canlı konum paylaştığınızda veya seçicideki konum düğmesini kullandığınızda ister. Uygulama açılırken hiçbir zaman istemez.

- **Tarayıcı.** İlk seferde tarayıcı kendi sorusunu gösterir. Hayır dediyseniz adres çubuğunun solundaki simgeye tıklayın, site ayarlarını açın, Konum'u İzin ver yapın ve tekrar deneyin.
- **Android.** İlk seferde Android konumunuzu kullanma izni ister. Hayır dediyseniz Cove, **Ayarları aç** düğmeli bir mesaj gösterir. Ayarlarda İzinler'i, sonra Konum'u açıp izin verin.
- Cihazınızın konum anahtarı kapalıysa önce sistem ayarlarından açın.

## Masaüstü notları

| Platform | Ne beklemeli |
| --- | --- |
| Windows | Konum, sistemin konum hizmetini kullanır. Windows Ayarları'nda Gizlilik altında Konum'un açık olduğundan ve masaüstü uygulamalarının kullanabildiğinden emin olun. |
| macOS | macOS, konumunuzu kullanmak için bir kez izin ister. Sonradan Sistem Ayarları'nda Gizlilik ve Güvenlik, ardından Konum Servisleri bölümünden değiştirebilirsiniz. |
| Linux | Masaüstü uygulamasında mevcut konum ve canlı konum gönderme kullanılamaz; Cove "Bu cihaz konum paylaşamıyor" der. Haritada bir yer seçip gönderebilirsiniz, tarayıcıdaki web istemcisi ise her zamanki gibi çalışır. |

## Harita önizlemeleri ve çevrimdışı haritalar

Mesajdaki küçük harita, yeri çevresinden bir bölümle birlikte gösterir; böylece yalnızca sokağı değil, yerin nerede olduğunu da görürsünüz. Cove ayrıca görselin hemen dışındaki karoları ve aynı görünümü bir ve iki yakınlaştırma adımı uzaktan da yükler; bu yüzden seçicide ya da tam haritada biraz uzaklaştırınca harita boş kareler olmadan hemen görünür. Bir karo yüklenirken yerinde, daha düşük yakınlaştırmadan gelen bulanık bir sürümü durur.

Cove yüklediği harita görsellerini cihazınızda tutar (varsayılan olarak 50 MB'a kadar) ve sunucunuzun belirlediği süre sonunda (`[maps] cache_days`) yeniler; böylece gördüğünüz haritalar daha hızlı açılır ve bir süre bağlantı olmadan da görünür. Bunları silmek için oturumu kapatın ya da **Ayarlar > Veri ve Depolama > Haritalar** altında **Temizle**'ye basın. Sınırı (50, 100 veya 250 MB) aynı sayfadan seçersiniz.

**Haritaları çevrimdışı sakla** (varsayılan olarak kapalı, aynı yerde) sizinle paylaşılan yerlerin ve SOS'lerin çevresindeki haritayı da, her birinin yaklaşık 2 km çevresine kadar, bağlantı olmadan görünsün diye saklar. Yalnızca sunucunuz izin verirse çalışır: yöneticinin `[maps] area_cache` ayarını açması gerekir; bu, kendi karo sunucusu olan sunucular içindir, çünkü herkese açık OpenStreetMap karo sunucusu haritaların toplu indirilmesine izin vermez. Karo adresi OpenStreetMap sunucusu olduğu sürece sunucu bunu açmayı reddeder. `area_cache`, `area_radius_km` ve `area_max_zoom` için [`[maps]`](/docs/configuration/reference/#maps) bölümüne bakın.

## Gizlilik

- **Konumu yalnızca sohbettekiler görür.** Konum, o sohbetin diğer mesajları gibi saklanır.
- **Haritalar sunucunuzdan geçer.** Harita görüntülerini ve yer aramasını cihazınız değil sunucunuz alır. Harita sağlayıcısı (varsayılan olarak OpenStreetMap) sunucunuzun isteklerini görür; kimin neye baktığını öğrenmez. Sunucunuz koordinatları ve aramaları günlüğe yazmaz.
- **Canlı konum sunucunuzda kalır.** Başka sunucularla paylaşılmaz; başka bir sunucuyla ortak kanallarda konum mesajı gönderilemez.
- **Siz dokunmadan hiçbir şey gönderilmez.** Bir bot, konumunuzu isteyen bir düğme gösterebilir. Düğmeye basınca "Konumunuz bu botla paylaşılsın mı?" sorusu açılır ve siz onaylayana kadar hiçbir şey gönderilmez. Gönderdiğiniz şey sohbette yayımlanır; yani neyi paylaştığınızı her zaman görürsünüz.

Sunucu yöneticileri haritaları kapatabilir veya kendi harita kaynaklarını kullanabilir. Yapılandırma başvurusunda [`[maps]`](/docs/configuration/reference/#maps) bölümüne (İngilizce) ve [Bağlantı önizlemeleri](../../security/link-previews/) sayfasına bakın.
