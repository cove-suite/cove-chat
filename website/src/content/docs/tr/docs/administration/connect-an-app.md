---
title: Uygulama bağlama
description: Kendi sunucusunda çalışan bir uygulama, belirteç kopyalamadan tek adımda Cove sunucunuzda bir bot alır.
---

Bazı uygulamalar kendi sunucularında çalışır ve sohbetlerinizle bir bot üzerinden konuşur. Bot oluşturup belirtecini kopyalamak yerine böyle bir uygulamayı tek adımda bağlayabilirsiniz. Bunu yalnızca sunucu **sahibi ve yöneticileri** yapabilir.

## Başlama

Uygulamanın içinden Cove’a bağlanmayı seçin ya da uygulama pazar yerindeyse:

1. **Settings > Server admin > Marketplace** bölümünü açın ve uygulamayı seçin. Üzerinde **Kendi sunucusunda çalışır** yazar.
2. Uygulamanın size ait kopyasının adresini yazın, örneğin `boards.example.com`, ve **Devam** düğmesine basın.
3. Uygulama açılır. Orada onaylayın; sizi Cove’a geri getirir.

## Onaylama

Onay sayfası uygulamanın kendine ne ad verdiğini, **hangi adreste çalıştığını**, neler yapabileceğini ve botunun alacağı adı gösterir. Ad değiştirilebilir. Ada değil adrese güvenin: yalnızca tanıyorsanız devam edin. **Bağla** düğmesine basın ya da uygulamaya hiçbir şey verilmemesi için **İptal** deyin.

Bağlamak botu hiçbir sohbete eklemez. Sohbet yöneticisi onu sohbet ayarlarında **Bots** altından ekler. Uygulamanın istediği izinler işaretli gelir ve sohbet yöneticisi bunları değiştirebilir.

Bot gizlidir: Explore’da bulunmaz. Yine de her sohbet yöneticisi onu yönettiği sohbete ekleyebilir.

## Sonrası

- Botun ayarları ve profili **Bağlı uygulama** ve adresini gösterir.
- Aynı uygulamayı yeniden bağlamak botu ve sohbetleri korur; eski bağlantı çalışmaz olur.
- Bir uygulamanın erişimini kesmek için **Bots** bölümünde botunu kapatın ya da silin.
- Bağlantılar [denetim günlüğüne](/docs/administration/audit-and-retention/) yazılır.

Geliştiriciler için: Bot API başvurusundaki [uygulama bağlama](https://github.com/cove-suite/cove-chat/blob/main/docs/bots-api.md#13-connecting-an-app) bölümü.
