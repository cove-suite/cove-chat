---
title: Bot pazar yeri
description: Sunucu yöneticisi ekranından hazır botları sunucunuza ekleyin; beş bot türünün ne yaptığını, birini kurmanın neden güvenli olduğunu ve kendi botunuzu pull request ile nasıl yayımlayacağınızı öğrenin.
---

Bot Pazar Yeri, [covechat.dev/marketplace](/marketplace/) adresinde yayımlanan hazır botların listesidir. Sahip ya da yönetici **Server admin > Marketplace** bölümünden birini seçer, birkaç ayarı düzenler ve kurar. Bot, BOT rozetiyle normal bir bot hesabı olarak görünür ve onu kuran yöneticiye aittir.

## Bot kurma

1. **Settings > Server admin > Marketplace** bölümünü açın (web veya Android). Sahip ve yöneticiler kurabilir; moderatörler de burayı açabilir ama yalnızca okuyabilir (aşağıya bakın).
2. Arayın ya da kategoriye göre süzün, ne yaptığını okumak için bir bot açın.
3. Ayarlarını doldurun (formda makul varsayılanlar vardır) ve **Install** düğmesine basın.
4. Botu, çalışmasını istediğiniz sohbetlere diğer botlarla aynı şekilde ekleyin. Yalnızca eklendiği sohbetlerde çalışır.

Aynı ekranda **Installed** ve **Update available** rozetleri görünür. Kurulu bir botu açıp ayarlarını değiştirebilir (**Save settings**), yeni sürüme güncelleyebilir ya da kaldırabilirsiniz. Kaldırmak bot hesabını siler ve her sohbetten çıkarır, bu yüzden önce onayınız istenir.

Botların kurulması, kaldırılması, ayarlarının değiştirilmesi ve güncellenmesi [denetim günlüğüne](/tr/docs/administration/audit-and-retention/) yazılır.

## Moderatörler neler yapabilir

Moderatörler **Marketplace** ve **Uploaded bots** bölümlerini açıp göz atabilir: listeye bakabilir, bir botun ne yaptığını okuyabilir ve nelerin kurulu olduğunu görebilir. **Install**, **Save settings**, **Update** ve **Remove** düğmeleri onlara açık değildir ve bir not, botları yalnızca sunucu yöneticilerinin kurabildiğini söyler. Sunucu da bunu denetler, yani başka bir uygulamadan aşılamaz.

## Botu kimler bulabilir

Kurulu bot varsayılan olarak **listelenir**: sunucunun her üyesi onu bulabilir, profilini açabilir ve doğrudan sohbette ona yazabilir. Kurulum penceresinde bunun için **Anyone on this server can find and message this bot** anahtarı vardır ve varsayılan olarak açıktır.

- Sahip ve yöneticiler bunu sonradan kurulu botlar listesinden değiştirebilir. Moderatörler yalnızca görebilir.
- Bu ayar gelmeden önce kurulan botlar, bir yönetici açana kadar listelenmez; bu tek tıklamadır.
- Listelenmek, kanal yöneticilerinin botu bir sohbete eklemesine izin vermez. Bu hâlâ olağan kurallara bağlıdır: botun sahibi ya da bir sunucu yöneticisi ekleyebilir, ya da bot herkese açık olmalıdır.
- Devre dışı bir bot asla listelenmez ve ona mesaj atılamaz. Üyeler listelenmemiş botu "bulunamadı" olarak görür.
- Listeleme ve listeden çıkarma denetim günlüğüne yazılır (`bot.list` ve `bot.unlist`).

## Beş bot türü

| Tür | Ne yapar |
| --- | --- |
| `commands` | Eğik çizgi komutlarına (ve `!` ya da `/` ile başlayan mesajlara) sabit veya rastgele bir yanıtla karşılık verir ya da sizin tuttuğunuz bir listeden yanıt arar (SSS). |
| `welcome` | İnsanlar bir sohbete katıldığında onları karşılar. |
| `scheduled` | Seçtiğiniz bir zamanda (örneğin hafta içi her gün 09:30) ya da sıraladığınız tarihlerde (doğum günleri) mesaj gönderir. Saat dilimine uyar. |
| `rss` | Bir RSS ya da Atom akışının yeni öğelerini, her kontrolde en fazla birkaç tane olacak şekilde gönderir. |
| `poll` | Mevcut anket özelliğiyle anket başlatır: `/poll Question \| Option 1 \| Option 2`. |

Başlangıç botları Welcome, Standup reminder, Dice and 8-ball, Newsfeed, Quick poll, FAQ ve Birthdays'dir.

## Neden güvenli

- **Hiçbir kod indirilmez ya da çalıştırılmaz.** Pazar yeri botu veridir: komut listesi, mesaj şablonu ve ayar formu. Sunucunuzun yerleşik motoru bunu yorumlar. İnternetten hiçbir şey çalışmadığı için yalıtılacak bir şey yoktur.
- **Botlar yalnızca sıradan bir botun erişebildiğine erişir.** Pazar yeri botunun token'ı ve webhook'u yoktur. İzinleri türüne göre sabittir (komutları görmesi gereken yerde mesajları okuma, mesaj gönderme, karşılama için üyeleri görme) ve yalnızca eklendiği sohbetlerde çalışır. Her bot gibi hız sınırı vardır.
- **Akışlar webhook'larla aynı ağ korumasından geçer.** Sahip, ayarlarda özel webhook adreslerine izin vermedikçe bir haber akışı botu iç ağınıza yönlendirilemez.
- **Katalog imzalanabilir.** `marketplace.public_key` ayarlayıp `marketplace.require_signature` seçeneğini açarsanız sunucu, yanında yayımlanan imzayla eşleşmeyen her kataloğu reddeder.
- **Denetim sizde kalır.** Güncelleme kendiliğinden kurulmaz, sunucunuzdan daha yeni sunucu isteyen bot kurulamaz ve sahip tüm pazar yerini kapatabilir.

## Sahip için ayarlar

| Ayar | Anlamı |
| --- | --- |
| `marketplace.enabled` | Pazar yerini açar veya kapatır (varsayılan açık). Kapalıyken kurulu botlar yanıt vermez. |
| `marketplace.url` | Kataloğun alındığı yer (varsayılan `https://covechat.dev/marketplace/v1/catalog.json`). Yalnızca sahip. |
| `marketplace.require_signature` | Geçerli imzası olmayan kataloğu reddet (varsayılan kapalı). Yalnızca sahip. |
| `marketplace.public_key` | İmzanın denetlendiği base64 ed25519 anahtarı. Yalnızca sahip. |

Liste bir saat önbellekte tutulur. Web sitesine ulaşılamazsa sunucu yüklenebilen son listeyi ya da sunucu sürümünüzle gelen listeyi gösterir ve bunu ekranın üstünde belirtir.

## Kendi botunuzu yayımlayın

Pazar yeri botları [Cove deposuna](https://github.com/cove-suite/cove-chat) pull request ile yayımlanır.

1. Avatarınızı (küçük, kare bir PNG, en fazla 512 px) `website/public/marketplace/v1/catalog.json` dosyasının yanına ekleyin.
2. `catalog.json` dosyasına bir kayıt ekleyin: bir `id` (ters DNS biçiminde, örneğin `com.example.greeter`), bir `name`, önerilen bir `username`, `short` ve `long` açıklamalar, bir `author`, semver bir `version`, bir `category`, `avatar` dosya adı, gereken `min_server_version`, `kind` ve `definition`. Çeviriler (`fa`, `ar`, `ru`, `tr`) memnuniyetle karşılanır ama zorunlu değildir.
3. Yöneticinin değiştirebileceği ayarları `definition.config` içinde tanımlayın (`string`, `text`, `number`, `select`, `channel` ve `bool` türleri; varsayılanlar, sınırlar ve desenlerle). Sunucu her kurulumu bu şemaya göre doğrular.
4. Sunucuya yerleşik kopyanın eşleşmesi için `node scripts/sync-marketplace-snapshot.mjs` komutunu çalıştırın ve arka uç testlerini koşun. Bir test kaydınızın geçerli olduğunu ve iki kopyanın aynı olduğunu denetler.
5. Pull request'i açın. Bakımcı tanımı inceler (yalnızca veridir) ve kataloğu yayımlarken imzalar.

Tam şema, mesaj şablonu simgeleri ve imzalama adımları depodaki [`docs/marketplace.md`](https://github.com/cove-suite/cove-chat/blob/main/docs/marketplace.md) dosyasındadır.
