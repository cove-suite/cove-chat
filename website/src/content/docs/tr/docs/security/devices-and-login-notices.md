---
title: Cihazlar ve giriş bildirimleri
description: Hesabınızın nerede oturum açtığını görün, tanımadığınız oturumları sonlandırın ve her cihazın yanındaki yerin, hiçbir adres sunucunuzdan çıkmadan nasıl bulunduğunu öğrenin.
---

Her Cove hesabı oturum açmış cihazları gösterir ve bir cihaz ilk kez oturum açtığında Cove hesabından bir **yeni giriş** mesajı gönderir. İkisi de IP adresinin yanında yaklaşık bir yer gösterir, örneğin "Tahran, İran".

## Kullanıcılar için

**Ayarlar → Gizlilik → Cihazlar** bölümünü açın. Liste önce bu cihazı, sonra oturum açmış her cihazı uygulaması, IP adresi, yeri ve son etkinlik zamanıyla gösterir. Bir cihazı çıkarmak için yanındaki **X** düğmesini, yalnızca bunu tutmak için **Diğer tüm oturumları sonlandır** düğmesini seçin. Bir cihazı tanımıyorsanız oturumunu sonlandırın ve parolanızı değiştirin.

Sunucu yerleşik konum veritabanını kullanıyorsa listenin altında **IP location by DB-IP** satırı görünür.

## Yer nasıl bulunur

Yer, **sunucunun kendisinde** duran bir veritabanından gelir. Bir adresi sorgulamak başka hiçbir hizmetle bağlantı kurmaz, bu yüzden hiçbir kullanıcı IP'si sunucunuzdan çıkmaz.

Cove ücretsiz [DB-IP](https://db-ip.com) Lite veritabanlarını kullanır (CC BY 4.0; bu yüzden kaynak satırı gösterilir). Sunucu, ilk başlatmada dosyayı arka planda veri klasörüne indirir, geçerli bir veritabanı olduğunu doğrular ve ayda bir yeniler. İndirme başarısız olursa eski dosya kullanılmaya devam eder ve günlüğe tek satır yazılır. Sunucunun başlaması indirmeyi hiç beklemez; ilk dosya gelene kadar konumlar bilinmiyor görünür.

| Ayar | Gösterdiği | İndirme | Diskte |
|---|---|---|---|
| `off` | Yer yok, yalnızca IP adresi | yok | yok |
| `country` (varsayılan) | Ülke | yaklaşık 4 MB | yaklaşık 8 MB |
| `city` | Şehir ve ülke | yaklaşık 60 MB | yaklaşık 130 MB |

IP ile konum belirleme yaklaşıktır. Mobil ağlar, VPN'ler ve paylaşılan bağlantılar çoğu zaman kişinin bulunduğu şehirden farklı bir şehir gösterir; bu yüzden varsayılan olarak yalnızca ülke gösterilir.

## Sunucu yöneticileri için

Veritabanını **Admin → Settings → IP location** altından veya `config.toml` içinden seçin:

```toml
[sessions]
geoip = "country"   # off | country | city
```

Yönetim paneli değişikliği hemen uygular, yeniden başlatma gerekmez. `city` seçildiğinde daha büyük indirme arka planda başlar.

Kendi MaxMind GeoLite2 veya GeoIP2 veritabanınızı kullanmak için `geoip_db_path` ayarına `.mmdb` dosyasının yolunu yazın. Yerleşik olana göre önceliklidir, `geoip` yok sayılır ve kaynak satırı gösterilmez.

Tüm anahtarlar için [config.toml başvurusuna](/docs/configuration/reference/#sessions) bakın. Giriş bildirimleri `sessions.login_notifications = false` ile kapatılabilir.
