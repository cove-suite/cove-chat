---
title: Android uygulaması
description: Yerel Cove Android istemcisini kurun ve sunucunuza bağlayın.
---

Android istemcisi yereldir (Kotlin ve Jetpack Compose). Mesajlaşmayı, sesli notları, grup aramalarını, Whisper'ı ve kaydırarak yanıtla ve ilet özelliklerini destekler.

## Kurulum

APK'yı [en son sürümden](https://github.com/cove-suite/cove-chat/releases/latest) indirin ve Android sorduğunda tarayıcınızdan veya dosya yöneticinizden kuruluma izin verin.

## Bağlanma

İlk açılışta sunucu seçme ekranında sunucu adresinizi girin, ardından oturum açın veya kaydolun. `chat.example.com` gibi çıplak bir alan adı yeterlidir: uygulama önce `https` dener. Önce bir göz atmak için `demo.covechat.dev` yazın. Ayrıntılar ve sorun giderme için bkz. [İstemciyi sunucuya bağlama](../connect/).

## Kendiniz derleyin

```bash
make android/compile     # fast Kotlin compile check
make android/build       # debug APK
make android/install     # install on a connected device or emulator
```

## Birden çok dosya

Ataş simgesiyle birkaç dosya seçin veya başka bir uygulamadan Cove ile paylaşın; gönderilmeden önce hepsi birlikte açılır. Burada bazılarını çıkarabilir, basılı tutup sürükleyerek sırasını değiştirebilir, açıklama ekleyebilir ve **Tek mesaj olarak gönder** seçeneğini kullanabilirsiniz. Fotoğraf ve videolar tek bir ızgarada, belgeler tek bir listede görünür. Bir mesaja en çok 10 dosya sığar, fazlası birkaç mesaja bölünür. Biri yüklenemezse diğerleri gönderilir ve yerinde yeniden deneme düğmesi kalır. Grubun dosyaları arasında gezinmek ve yalnızca birini kaydetmek, iletmek veya silmek için bir fotoğrafı açın. Bunun için sunucunun desteklemesi gerekir; eski bir sunucuda her dosya ayrı gönderilir.

## Açık oda

Bir yönetici açık odayı açtığında, oda sohbetlerinizin üstünde görünür ve içeride kimlerin olduğunu gösterir. Konuşmak için **Katıl** düğmesine dokunun; kimsenin telefonu çalmaz. İçerisi diğer aramalar gibidir. Moderatörler ve üstü, birini kutucuğundaki düğmeyle çıkarabilir; o kişi 5 dakika geri gelemez.

## E-posta uyarıları

Sunucu e-posta gönderiyorsa, **Settings > Notifications > E-posta** bölümünden yokken kaçırdığın mesajlar için e-posta alabilirsin. Adresini ekle, gönderilen 6 haneli kodu yaz, sonra ne kadar bekleneceğini ve yalnızca direkt mesajlarla bahsetmelerin sayılıp sayılmayacağını seç. E-posta kimin ne yazdığını asla söylemez ve adresi yalnızca sen görürsün. Sahip ve yöneticiler posta sunucusunu **Server admin > Config** bölümünde ayarlar: önce bir deneme e-postası gönder, sonra uyarıları aç.

## Güncellemeler

GitHub'dan ya da indirilmiş bir APK'dan kurulan derlemeler kendilerini güncelleyebilir. Uygulama mağazasından gelen derlemeler bunun yerine mağaza tarafından güncellenir.

- **Kontrol.** Başlangıçtan sonra uygulama, sürüm manifestini kullanarak ve GitHub'a dönüş yaparak günde en fazla bir kez daha yeni bir APK arar. Kontrol, Cove oturumunuzu göndermez.
- **Nerede görünür.** Ayarlar'ın en üstünde rozetli bir **Güncelleme mevcut** kaydı ve sohbet listesinde bir kez gösterilen, kapatılabilir bir kart. Asla iletişim kutusu açmaz ve hiçbir şeyi engellemez.
- **İndirme.** **Ayarlar > Uygulama güncellemeleri** bölümünde notları okuyun ve **İndir** düğmesine dokunun. **Güncellemeleri otomatik indir** varsayılan olarak kapalıdır; açıkken yalnızca ölçülmeyen Wi-Fi üzerinde indirir.
- **Doğrulama.** APK, indirmeden sonra ve yükleyici açılmadan hemen önce manifestteki SHA-256 ile kontrol edilir. Eşleşmeyen dosya silinir.
- **Kurulum.** **Güncellemeyi kur** düğmesine dokunun. Android, Cove'dan uygulama kurması için izin ister ("bilinmeyen uygulamaları kur"); henüz izin verilmemişse Cove önce o ayarlar ekranını açar. Android ardından kendi onayını gösterir, böylece bir güncelleme asla sessizce kurulmaz.

:::caution
Android kurulum akışı yenidir ve yalnızca birim testleriyle kontrol edildi, henüz bir cihaz yelpazesinde denenmedi. Önce bir test kurulumunda deneyin. APK'yı her zaman [sürümler sayfasından](https://github.com/cove-suite/cove-chat/releases/latest) elle kurabilirsiniz.
:::
