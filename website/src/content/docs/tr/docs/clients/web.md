---
title: Web istemcisi
description: Cove web istemcisini sunun ve kullanın.
---

Web istemcisi statik bir React uygulamasıdır. API'nizin nerede olduğunu bilmesi gerekir.

## Docker

`ghcr.io/cove-suite/covechat-webclient` imajını kullanın ve `VITE_API_URL` değerini ayarlayın. Bkz. [Docker ve Compose](../../self-hosting/docker/).

## Statik barındırma

```bash
make front/install
VITE_API_URL=https://chat.example.com make front/build
```

`client-web/dist/` dizinini herhangi bir statik barındırıcıya yükleyin. Bilinmeyen yollar için `index.html` sayfasına dönmesi (tek sayfa uygulaması yönlendirmesi) için onu yapılandırın. `server.frontend_origin` değerinin sitenin sunulduğu origin ile aynı olması gerektiğini unutmayın.

## Tarayıcı gereksinimleri

Chrome, Edge, Firefox ve Safari'nin güncel sürümleri. Aramalar, sesli notlar ve ekran paylaşımı HTTPS gerektirir.

## Oturum açma

Web oturumları CSRF korumalı bir httpOnly çerezi kullanır, böylece yerel depolamada hiçbir token saklanmaz.

## Uygulama gibi yükleyin

**Ayarlar > Uygulamayı yükle** seçeneğini açın. iPhone ve iPad'de Safari'de **Paylaş > Ana Ekrana Ekle** seçeneğini kullanın. Cove'un kendi penceresi ve simgesi olur, bağlantı olmadan da açılır. Yeni mesajlar için bağlantı gerekir.

Site HTTPS üzerinden sunulmalıdır. Düğme yoksa tarayıcınız web uygulaması yükleyemiyordur.

## Açık oda

Bir yönetici açık odayı açtığında, sohbet listesinin ilk satırı olur ve içeride kimlerin olduğunu gösterir. Girmek için **Katıl**'a basın; kimsenin telefonu çalmaz ve bildirim gönderilmez. İçeride her arama gibi çalışır: mikrofon, kamera ve ekran paylaşımı. Başka bir sohbet açarsanız arama küçük bir panelde sürer.

## E-posta uyarıları

Sunucu e-posta gönderiyorsa Cove, mesaj kaçırdığınızda size yazabilir. **Ayarlar > Bildirimler > E-posta** altında **Mesaj kaçırdığımda e-posta gönder** seçeneğini açın, adresinizi ekleyin, parolanız veya geçiş anahtarınızla onaylayın ve gelen 6 haneli kodu yazın. Ne kadar bekleneceğini (15 dakika, 1, 4 veya 24 saat) ve yalnızca doğrudan mesajlarla bahsetmelerin sayılıp sayılmayacağını seçin. Adresinizi yöneticiler dahil kimse görmez. E-posta yalnızca kaç sohbette kaç mesajın beklediğini söyler, kimin ne yazdığını söylemez ve e-postaları durdurma bağlantısı içerir.

## Birden fazla dosya gönderme

Dosyaları açık bir sohbete sürükleyin, ek düğmesinden birkaçını seçin ya da yapıştırın. Fotoğraf ve videolar için bırakılacak iki alan vardır: **Fotoğraf olarak gönder** onları doğrudan sohbette gösterir, **Dosya olarak gönder** özgün boyutu ve kaliteyi korur.

Gönderilmeden önce ne göndereceğinizi görürsünüz. Bir dosyayı çıkarabilir, fotoğrafları sürükleyerek sıralayabilir, açıklama ekleyebilir ve **Tek mesaj olarak gönder** açıkken hepsini birlikte gönderebilirsiniz; bir mesajda en fazla on dosya olur. Mesajın tamamını yanıtlayabilir, iletebilir, sabitleyebilir ve silebilir, ya da tek bir fotoğrafı açıp yalnız onu kaydedebilir, iletebilir veya silebilirsiniz. Tek mesaj olarak göndermek için sunucunun bunu desteklemesi gerekir.
