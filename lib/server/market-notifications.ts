import {db} from '@/lib/server/store';
import {DEFAULT_EMAIL_FROM,DEFAULT_SUPPORT_EMAIL,getAppUrl,supportWhatsAppUrl,type RenderedEmail} from '@/lib/auth-email';
import {env} from 'cloudflare:workers';
import type {MarketEmailEvent} from '@/lib/market/email-template-types';
import {marketCardThumbnails} from '@/lib/server/market-card-thumbnails';
import {marketShippingDeadline} from '@/lib/market/shipping-deadline';
import {orderEmailPerspectiveLine} from '@/lib/market/order-email-perspective';

type Event=MarketEmailEvent;
type NotificationItem={name:string;code:string;language:string;variant:string;rarity?:string;condition?:string;quantity:number;unitAmount?:number;imageUrl?:string|null};
export type NotificationDetails={participant?:string;participantRole?:'buyer'|'seller'|'cancelled-by';recipientRole?:'buyer'|'seller';actorRole?:'buyer'|'seller';sellerPayoutAmount?:number;amount?:number;currency?:string;itemCount?:number;message?:string;reportReason?:string;photoCount?:number;orderCode?:string;listingTitle?:string;items?:NotificationItem[];subtotal?:number;shippingFee?:number;courier?:string;trackingNumber?:string;trackingStatus?:string;city?:string;postalCode?:string;shippingDeadline?:string;reportDeadline?:string;membershipDays?:number;membershipEndsAt?:string;expiresAt?:string;disputeDecision?:string;requestedResolution?:string;refundAmount?:number;shippingRefund?:number;decisionNote?:string;timezone?:string;region?:string};

const copy:Record<Event,{en:{subject:string;line:string;cta:string};id:{subject:string;line:string;cta:string}}>= {
  'wishlist-match':{en:{subject:'A wishlist card is listed',line:'A listing matches your saved printing and preferences',cta:'View listing'},id:{subject:'Kartu yang Anda inginkan tersedia',line:'Ada listing yang cocok dengan cetakan dan preferensi Anda',cta:'Lihat listing'}},
  'price-drop':{en:{subject:'A saved listing costs less',line:'The price dropped on a listing you saved',cta:'View listing'},id:{subject:'Harga listing tersimpan turun',line:'Harga listing yang Anda simpan kini lebih rendah',cta:'Lihat listing'}},
  'new-offer':{en:{subject:'New offer for your listing',line:'A collector made an offer on your listing',cta:'Review offer'},id:{subject:'Penawaran baru untuk listing Anda',line:'Kolektor mengajukan penawaran untuk listing Anda',cta:'Lihat penawaran'}},
  counteroffer:{en:{subject:'A counteroffer is waiting',line:'A new price is waiting in your conversation',cta:'Review conversation'},id:{subject:'Ada penawaran balik',line:'Harga baru menunggu di percakapan Anda',cta:'Lihat percakapan'}},
  accepted:{en:{subject:'Your offer was accepted',line:'The seller accepted your offer',cta:'Open conversation'},id:{subject:'Penawaran Anda diterima',line:'Penjual menerima penawaran Anda',cta:'Buka percakapan'}},
  declined:{en:{subject:'An update on your offer',line:'The other collector declined your offer',cta:'View conversation'},id:{subject:'Pembaruan penawaran Anda',line:'Kolektor tersebut menolak penawaran Anda',cta:'Lihat percakapan'}},
  'offer-unavailable':{en:{subject:'Some cards in your offer have sold',line:'The offer is closed because none of its cards remain available',cta:'View conversation'},id:{subject:'Kartu dalam penawaran sudah terjual',line:'Penawaran ditutup karena kartu yang diminta sudah tidak tersedia',cta:'Lihat percakapan'}},
  message:{en:{subject:'A new message about your listing',line:'You have a new Market message',cta:'Open conversation'},id:{subject:'Pesan baru tentang listing Anda',line:'Ada pesan Market baru untuk Anda',cta:'Buka percakapan'}},
  'photo-request':{en:{subject:'A buyer asked for card photos',line:'A buyer requested photos from your listing',cta:'Open conversation'},id:{subject:'Pembeli meminta foto kartu',line:'Pembeli meminta foto dari listing Anda',cta:'Buka percakapan'}},
  'photo-shared':{en:{subject:'New card photos in your conversation',line:'The seller added card photos to your conversation',cta:'View photos'},id:{subject:'Ada foto kartu baru di percakapan',line:'Penjual menambahkan foto kartu ke percakapan Anda',cta:'Lihat foto'}},
  'order-paid':{en:{subject:'Your Market order is paid',line:'Your payment is confirmed, and the seller will prepare your cards for shipping.',cta:'View order'},id:{subject:'Pesanan Market Anda sudah dibayar',line:'Pembayaran Anda sudah diterima, penjual akan menyiapkan kartu untuk dikirim.',cta:'Lihat pesanan'}},
  'order-seller-paid':{en:{subject:'Order paid, arrange shipping',line:'The buyer paid for your order',cta:'Prepare shipment'},id:{subject:'Pesanan dibayar, atur pengiriman',line:'Pembeli sudah membayar pesanan Anda',cta:'Siapkan pengiriman'}},
  'order-shipped':{en:{subject:'Your Market order is on its way',line:'The seller shipped your order',cta:'Track shipment'},id:{subject:'Pesanan Market Anda sedang dikirim',line:'Penjual telah mengirim pesanan Anda',cta:'Lacak pengiriman'}},
  'order-tracking':{en:{subject:'Shipment update',line:'The carrier updated your shipment',cta:'Track shipment'},id:{subject:'Pembaruan pengiriman',line:'Kurir memperbarui status paket Anda',cta:'Lacak pengiriman'}},
  'order-received':{en:{subject:'The buyer received their order',line:'The buyer confirmed delivery',cta:'View order'},id:{subject:'Pembeli sudah menerima pesanan',line:'Pembeli mengonfirmasi pengiriman',cta:'Lihat pesanan'}},
  'order-auto-completed':{en:{subject:'Your Market order is complete',line:'The 48-hour review period ended without a report',cta:'View order'},id:{subject:'Pesanan Market selesai',line:'Masa pemeriksaan 48 jam berakhir tanpa laporan',cta:'Lihat pesanan'}},
  'order-cancelled':{en:{subject:'Unpaid order cancelled',line:'The other party cancelled this unpaid order',cta:'View order'},id:{subject:'Pesanan yang belum dibayar dibatalkan',line:'Pihak lain membatalkan pesanan ini sebelum pembayaran',cta:'Lihat pesanan'}},
  'order-expired':{en:{subject:'Payment deadline passed',line:'Payment was not received before the deadline. The order is closed and the cards are available again.',cta:'View order'},id:{subject:'Batas pembayaran berakhir',line:'Pembayaran belum diterima sampai batas waktu. Pesanan ditutup dan kartu kembali tersedia.',cta:'Lihat pesanan'}},
  'order-payment-reminder':{en:{subject:'Your Market payment is still pending',line:'The payment window for this order is closing soon.',cta:'Finish payment'},id:{subject:'Pembayaran Market Anda masih tertunda',line:'Batas pembayaran pesanan ini segera berakhir.',cta:'Selesaikan pembayaran'}},
  'order-shipping-reminder-day':{en:{subject:'Shipping deadline approaching',line:'Arrange shipment by the ship-by time shown below.',cta:'Arrange shipping'},id:{subject:'Batas pengiriman pesanan mendekat',line:'Atur pengiriman sebelum batas waktu yang tercantum di bawah.',cta:'Atur pengiriman'}},
  'order-shipping-reminder-soon':{en:{subject:'This order is due to ship soon',line:'The ship-by time is approaching. Arrange the shipment or contact the buyer if you need help.',cta:'Arrange shipping'},id:{subject:'Batas pengiriman pesanan segera tiba',line:'Batas waktu pengiriman sudah dekat. Atur pengiriman atau hubungi pembeli jika perlu bantuan.',cta:'Atur pengiriman'}},
  'order-dispute-opened':{en:{subject:'A buyer reported an order problem',line:'The buyer submitted a report and evidence. The order is on hold while it is reviewed.',cta:'View order'},id:{subject:'Pembeli melaporkan masalah pesanan',line:'Pembeli mengirim laporan dan bukti. Pesanan ditahan selama pemeriksaan.',cta:'Lihat pesanan'}},
  'order-dispute-response':{en:{subject:'The seller responded to your order report',line:'The seller added a response to your report. VivrePlay staff will review both sides.',cta:'View order'},id:{subject:'Penjual menanggapi laporan pesanan',line:'Penjual menambahkan tanggapan. Tim VivrePlay akan memeriksa kedua sisi.',cta:'Lihat pesanan'}},
  'order-dispute-resolved':{en:{subject:'A decision was made on your order report',line:'VivrePlay staff reviewed the report and recorded a decision. Open the order for details.',cta:'View order'},id:{subject:'Keputusan laporan pesanan tersedia',line:'Tim VivrePlay telah meninjau laporan dan mencatat keputusan. Buka pesanan untuk melihat detail.',cta:'Lihat pesanan'}},
  'pro-activated':{en:{subject:'Market Pro is active',line:'Your Market Pro membership is active. Your benefits are ready to use.',cta:'View your membership'},id:{subject:'Market Pro aktif',line:'Keanggotaan Market Pro Anda sudah aktif dan manfaatnya siap digunakan.',cta:'Lihat keanggotaan'}},
  'pro-payment-pending':{en:{subject:'Your Market Pro checkout is ready',line:'Your checkout is ready. Complete payment before the deadline to activate your membership.',cta:'Continue payment'},id:{subject:'Checkout Market Pro siap',line:'Checkout siap. Selesaikan pembayaran sebelum batas waktu agar keanggotaan aktif.',cta:'Lanjutkan pembayaran'}},
  'pro-payment-reminder':{en:{subject:'Your Market Pro payment is due soon',line:'Your payment deadline is approaching. Complete payment to start your membership.',cta:'Continue payment'},id:{subject:'Batas pembayaran Market Pro segera berakhir',line:'Batas pembayaran Anda segera berakhir. Selesaikan pembayaran untuk memulai keanggotaan.',cta:'Lanjutkan pembayaran'}},
  'pro-payment-expired':{en:{subject:'Your Market Pro payment expired',line:'The payment window ended before payment was received. Your membership has not started.',cta:'View your membership'},id:{subject:'Pembayaran Market Pro kedaluwarsa',line:'Batas pembayaran berakhir sebelum pembayaran diterima. Keanggotaan Anda belum dimulai.',cta:'Lihat keanggotaan'}},
  'pro-payment-failed':{en:{subject:'Your Market Pro payment was not completed',line:'We could not confirm your payment, so your membership has not started.',cta:'View your membership'},id:{subject:'Pembayaran Market Pro belum berhasil',line:'Pembayaran Anda belum dapat dikonfirmasi, jadi keanggotaan belum dimulai.',cta:'Lihat keanggotaan'}},
  'pro-payment-review':{en:{subject:'We are checking your Market Pro payment',line:'Your payment arrived after the payment window. We are checking its status before activating your membership.',cta:'View payment status'},id:{subject:'Pembayaran Market Pro sedang diperiksa',line:'Pembayaran masuk setelah batas waktu. Kami sedang memeriksa statusnya sebelum mengaktifkan keanggotaan.',cta:'Lihat status pembayaran'}},
  'pro-expiring':{en:{subject:'Market Pro ends soon',line:'Your membership ends within the next 7 days. It will not renew automatically. Renew from your profile to keep your benefits.',cta:'Manage membership'},id:{subject:'Market Pro segera berakhir',line:'Keanggotaan Anda berakhir dalam 7 hari ke depan dan tidak diperpanjang otomatis. Perpanjang dari profil untuk tetap memakai manfaatnya.',cta:'Kelola keanggotaan'}},
  'pro-expired':{en:{subject:'Your Market Pro membership has ended',line:'Your Market Pro membership has ended. You can start it again from your profile.',cta:'View membership'},id:{subject:'Keanggotaan Market Pro Anda berakhir',line:'Keanggotaan Market Pro Anda telah berakhir. Anda dapat mengaktifkannya kembali dari profil.',cta:'Lihat keanggotaan'}},
  'pro-boost-credits-reminder':{en:{subject:'Unused Market Pro Spotlight credits this month',line:'You still have free 3-day Spotlight credits remaining for this month. Use them on an active listing before the month resets.',cta:'Manage listings'},id:{subject:'Kredit Sorotan Market Pro bulan ini belum terpakai',line:'Anda masih memiliki kredit Sorotan 3 hari gratis untuk bulan ini. Gunakan pada listing aktif sebelum pergantian bulan.',cta:'Kelola listing'}},
  'auction-bid-placed':{en:{subject:'New bid on your auction',line:'A collector placed a new bid on your auction listing.',cta:'View auction'},id:{subject:'Bid baru pada lelang Anda',line:'Seorang kolektor baru saja memasang bid pada lelang Anda.',cta:'Lihat lelang'}},
  'auction-outbid':{en:{subject:'You have been outbid',line:'Another collector placed a higher bid on an auction you were leading.',cta:'Place a higher bid'},id:{subject:'Bid Anda terlampaui',line:'Kolektor lain memasang bid lebih tinggi pada lelang yang Anda pimpin.',cta:'Pasang bid lebih tinggi'}},
  'auction-won':{en:{subject:'You won the auction',line:'Congratulations! Your bid won this auction. Complete checkout to finalize your order.',cta:'Proceed to checkout'},id:{subject:'Anda memenangkan lelang',line:'Selamat! Bid Anda memenangkan lelang ini. Lanjutkan ke checkout untuk menyelesaikan pesanan.',cta:'Lanjut ke pembayaran'}},
  'auction-ended-seller':{en:{subject:'Your auction has ended',line:'Your auction has finished. Check the final result in Market.',cta:'View auction'},id:{subject:'Lelang Anda telah berakhir',line:'Lelang Anda telah selesai. Lihat hasil akhirnya di Market.',cta:'Lihat lelang'}},
  'credits-topped-up':{en:{subject:'VivrePlay Credits added',line:'Your VivrePlay Credits top-up has been credited to your wallet.',cta:'View Credits wallet'},id:{subject:'Kredit VivrePlay ditambahkan',line:'Isi ulang Kredit VivrePlay Anda telah masuk ke dompet.',cta:'Lihat dompet Kredit'}},
  'pro-auto-renewed-credits':{en:{subject:'Market Pro renewed with Credits',line:'Your Market Pro membership was automatically renewed using your VivrePlay Credits.',cta:'View membership'},id:{subject:'Market Pro diperpanjang pakai Kredit',line:'Keanggotaan Market Pro Anda diperpanjang otomatis menggunakan Kredit VivrePlay.',cta:'Lihat keanggotaan'}},
  'listing-boost-activated':{en:{subject:'Listing Spotlight is active',line:'Your listing is now featured near the top of the Market feed.',cta:'View listing'},id:{subject:'Sorotan Listing aktif',line:'Listing Anda kini ditampilkan sebagai Unggulan di bagian atas feed Market.',cta:'Lihat listing'}},
  'partner-application-received':{en:{subject:'Partner application received',line:'We received your Partner & Consign application. Our team will review your submission shortly.',cta:'Visit VivrePlay Market'},id:{subject:'Pendaftaran Partner diterima',line:'Kami telah menerima pendaftaran Partner & Consign Anda. Tim kami akan segera meninjaunya.',cta:'Kunjungi VivrePlay Market'}},
  'partner-application-approved':{en:{subject:'Welcome to VivrePlay Partner',line:'Your Partner & Consign application has been approved.',cta:'Open Market'},id:{subject:'Selamat bergabung sebagai Partner VivrePlay',line:'Pendaftaran Partner & Consign Anda telah disetujui.',cta:'Buka Market'}},
  'partner-application-declined':{en:{subject:'Update on your Partner application',line:'Thank you for applying to Partner & Consign with VivrePlay.',cta:'Open Market'},id:{subject:'Pembaruan pendaftaran Partner',line:'Terima kasih telah mendaftar Partner & Consign di VivrePlay.',cta:'Buka Market'}},
};

const trackingStatusCopy:Record<string,{en:string;id:string}>={picking_up:{en:'The courier is on the way to collect your parcel',id:'Kurir sedang menuju lokasi penjual'},picked:{en:'Picked up by the courier',id:'Paket sudah dijemput kurir'},in_transit:{en:'In transit to you',id:'Paket sedang dalam perjalanan'},dropping_off:{en:'Out for delivery',id:'Paket sedang diantar'},delivered:{en:'Delivered',id:'Paket sudah diantar'},on_hold:{en:'Shipment is on hold',id:'Pengiriman tertahan'},rejected:{en:'Shipment was rejected',id:'Pengiriman ditolak'},cancelled:{en:'Shipment was cancelled',id:'Pengiriman dibatalkan'},return_in_transit:{en:'Returning to the seller',id:'Paket sedang dikembalikan ke penjual'},returned:{en:'Returned to the seller',id:'Paket sudah dikembalikan ke penjual'},disposed:{en:'Shipment was disposed of by the courier',id:'Paket dimusnahkan oleh kurir'},courier_not_found:{en:'No courier was assigned',id:'Kurir belum ditemukan'}};

function trackingStatusLabel(value:string,id:boolean){
  const known=trackingStatusCopy[value];
  if(known)return known[id?'id':'en'];
  return value.replace(/[_-]+/g,' ').replace(/\b\w/g,char=>char.toUpperCase());
}

function escapeHtml(value:string){return value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]??char))}

function formatAmount(amount:number,currency:string,locale:string){try{return new Intl.NumberFormat(locale==='id'?'id-ID':'en-US',{style:'currency',currency:currency.toUpperCase(),maximumFractionDigits:currency.toUpperCase()==='JPY'?0:2}).format(amount)}catch{return `${currency.toUpperCase()} ${amount.toLocaleString()}`}}
function formatDateTimeWithOffset(value:string,language:string,region='ID',timezone='Asia/Jakarta'){
  const date=new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(value)?value:`${value.replace(' ','T')}Z`);
  if(Number.isNaN(date.getTime()))return value;
  const locale=`${language.toLowerCase().startsWith('id')?'id':'en'}-${region.toUpperCase()}`;
  let formatted:string;
  let offset='UTC';
  try{
    formatted=new Intl.DateTimeFormat(locale,{timeZone:timezone,dateStyle:'medium',timeStyle:'short'}).format(date);
    offset=new Intl.DateTimeFormat('en',{timeZone:timezone,timeZoneName:'longOffset'}).formatToParts(date).find(part=>part.type==='timeZoneName')?.value.replace(/^GMT/,'UTC')??'UTC';
  }catch{
    formatted=new Intl.DateTimeFormat(language.toLowerCase().startsWith('id')?'id-ID':'en-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'}).format(date);
    offset='UTC+07:00';
  }
  return`${formatted} (${offset})`;
}
function shippingDeadlineFromPayment(value:string|null|undefined,locale:string,timezone='Asia/Jakarta',region='ID'){
  const deadline=marketShippingDeadline(value??new Date().toISOString());
  return deadline?formatDateTimeWithOffset(deadline,locale,region,timezone):undefined;
}
function eventDetail(event:Event,details:NotificationDetails|undefined){
  if(event==='order-dispute-opened'&&details?.reportReason)return details.reportReason;
  if(event==='order-dispute-response'&&details?.message)return details.message;
  if(event==='order-dispute-resolved'&&details?.decisionNote)return details.decisionNote;
  if(event.startsWith('order-'))return undefined;
  if(event==='message'&&details?.message)return details.message;
  return undefined;
}

function personalizedCopy(event:Event,details:NotificationDetails|undefined,title:string,id:boolean,locale:string,surface:'email'|'push'='email'){
  const base=copy[event][id?'id':'en'];
  const name=details?.participant;
  const amount=details?.amount!==undefined&&details.currency?formatAmount(details.amount,details.currency,locale):undefined;
  const count=details?.itemCount;
  const cards=count?(id?`${count} kartu`:`${count} card${count===1?'':'s'}`):undefined;
  let subject=base.subject;
  let line=base.line;
  let cta=base.cta;
  switch(event){
    case 'wishlist-match':
    case 'price-drop':
      subject=id?`${event==='price-drop'?'Harga turun':'Kartu tersedia'}: ${title}${amount?`, ${amount}`:''}`:`${event==='price-drop'?'Price drop':'Wishlist match'}: ${title}${amount?`, ${amount}`:''}`;
      break;
    case 'new-offer':
      subject=id?`Penawaran untuk ${title}${amount?`, ${amount}`:''}`:`Offer for ${title}${amount?`, ${amount}`:''}`;
      line=surface==='push'?(id?`${name||'Kolektor'} menawarkan${amount?` ${amount}`:''}${cards?` untuk ${cards}`:''} pada listing ${title}`:`${name||'A collector'} offered${amount?` ${amount}`:''}${cards?` for ${cards}`:''} on your ${title} listing`):(id?'Ada penawaran baru untuk listing ini.':'A new offer is waiting on this listing.');
      break;
    case 'counteroffer':
      subject=id?`Penawaran balik untuk ${title}${amount?`, ${amount}`:''}`:`Counteroffer for ${title}${amount?`, ${amount}`:''}`;
      line=surface==='push'?(id?`${name||'Kolektor'} mengajukan${amount?` ${amount}`:''}${cards?` untuk ${cards}`:''} pada ${title}`:`${name||'A collector'} countered with${amount?` ${amount}`:''}${cards?` for ${cards}`:''} on ${title}`):(id?'Ada harga baru dalam percakapan listing ini.':'A new price is waiting in this listing conversation.');
      break;
    case 'accepted':
      subject=id?`Penawaran ${title} diterima${amount?`, ${amount}`:''}`:`Offer accepted for ${title}${amount?`, ${amount}`:''}`;
      line=surface==='push'?(id?`${name||'Penjual'} menerima penawaran${amount?` ${amount}`:''}${cards?` untuk ${cards}`:''} pada ${title}`:`${name||'The seller'} accepted your${amount?` ${amount}`:''}${cards?` offer for ${cards}`:''} on ${title}`):(id?'Kesepakatan siap ditinjau di percakapan.':'Review the agreed price and cards in your conversation.');
      break;
    case 'declined':
      subject=id?`Penawaran ${title} ditolak`:`Offer declined for ${title}`;
      line=surface==='push'?(id?`${name||'Kolektor'} menolak penawaran${amount?` ${amount}`:''}${cards?` untuk ${cards}`:''} pada ${title}`:`${name||'The other collector'} declined your${amount?` ${amount}`:''}${cards?` offer for ${cards}`:''} on ${title}`):(id?'Percakapan tetap tersedia jika Anda ingin meninjau penawarannya.':'The conversation is still open if you want to review the offer.');
      break;
    case 'offer-unavailable':
      subject=id?`Penawaran untuk ${title} ditutup`:`Offer closed for ${title}`;
      line=surface==='push'?(id?`Kartu dalam penawaran untuk ${title} sudah terjual.`:`The cards in your offer for ${title} have sold.`):(id?'Tidak ada kartu tersisa dari penawaran ini.':'None of the cards in this offer remain available.');
      break;
    case 'message':
      subject=id?`Pesan dari ${name||'kolektor'} tentang ${title}`:`Message from ${name||'a collector'} about ${title}`;
      line=surface==='push'?(id?`${name||'Kolektor'} mengirim pesan tentang listing ${title}`:`${name||'A collector'} sent a message about your ${title} listing`):(id?'Ada pesan baru di percakapan listing ini.':'There’s a new message in this listing conversation.');
      break;
    case 'photo-request':
      subject=id?`Permintaan foto untuk ${title}`:`Photo request for ${title}`;
      line=surface==='push'?(id?`${name||'Pembeli'} meminta foto${cards?` untuk ${cards}`:''} dari listing ${title}`:`${name||'The buyer'} asked for photos${cards?` of ${cards}`:''} from your ${title} listing`):(id?'Ada permintaan foto kartu di percakapan ini.':'A card photo request is waiting in this conversation.');
      break;
    case 'photo-shared':
      subject=id?`Foto kartu untuk ${title}`:`Card photos for ${title}`;
      line=surface==='push'?(id?`${name||'Penjual'} membagikan ${details?.photoCount??'beberapa'} foto${cards?` untuk ${cards}`:''} dari listing ${title}`:`${name||'The seller'} shared ${details?.photoCount??'new'} photos${cards?` of ${cards}`:''} from your ${title} listing`):(id?'Foto kartu baru tersedia di percakapan ini.':'New card photos are ready in this conversation.');
      break;
    case 'order-paid':
      subject=id?`Pembayaran ${details?.orderCode??title} berhasil`:`Payment received for ${details?.orderCode??title}`;
      line=id?'Pembayaran Anda sudah diterima. Penjual akan menyiapkan pesanan untuk dikirim.':'Your payment is confirmed. The seller will prepare your order for shipping.';
      cta=id?'Lihat pesanan':'View order';
      break;
    case 'order-seller-paid':
      subject=id?`Pesanan ${details?.orderCode??title} sudah dibayar`:`Order ${details?.orderCode??title} has been paid`;
      line=surface==='push'?(id?`${name||'Pembeli'} membayar${amount?` ${amount}`:''} untuk ${cards?`${cards} dari ${title}`:title}, kirim paling lambat ${details?.shippingDeadline??shippingDeadlineFromPayment(undefined,locale)}`:`${name||'The buyer'} paid${amount?` ${amount}`:''} for ${cards?`${cards} from ${title}`:title}, please ship by ${details?.shippingDeadline??shippingDeadlineFromPayment(undefined,locale)}`):(id?'Pembayaran pesanan sudah diterima, siapkan paket untuk dikirim paling lambat pada batas waktu di bawah.':'The buyer has paid, so please prepare the parcel and ship by the deadline below.');
      break;
    case 'order-shipped':
      subject=id?`Pesanan ${details?.orderCode??title} sedang dikirim`:`Order ${details?.orderCode??title} is on its way`;
      line=id?`Paket dikirim${details?.courier?` dengan ${details.courier}`:''}${details?.trackingNumber?`, nomor resi ${details.trackingNumber}`:''}.`:`Your parcel was shipped${details?.courier?` with ${details.courier}`:''}${details?.trackingNumber?`, tracking number ${details.trackingNumber}`:''}.`;
      cta=id?'Lacak pengiriman':'Track shipment';break;
    case 'order-tracking':{
      const status=details?.trackingStatus?trackingStatusLabel(details.trackingStatus,id):undefined;
      subject=id?`Pembaruan pengiriman ${details?.orderCode??title}`:`Shipment update for ${details?.orderCode??title}`;
      if(details?.trackingStatus==='delivered'){
        line=id?'Kurir menandai paket telah terkirim. Periksa kartu dan laporkan jika ada masalah dalam 48 jam setelah pengiriman.':'The carrier marked the parcel delivered. Check the cards and report a problem within 48 hours of delivery.';
        cta=id?'Periksa pesanan':'Review order';
      }else{
        line=id?`${status??'Status paket diperbarui'}${details?.courier?` oleh ${details.courier}`:''}${details?.trackingNumber?`, nomor resi ${details.trackingNumber}`:''}.`:`${status??'Your parcel status changed'}${details?.courier?` with ${details.courier}`:''}${details?.trackingNumber?`, tracking number ${details.trackingNumber}`:''}.`;
        cta=id?'Lacak pengiriman':'Track shipment';
      }
      break;
    }
    case 'order-payment-reminder':
      subject=id?`Selesaikan pembayaran ${details?.orderCode??title}`:`Complete payment for ${details?.orderCode??title}`;
      line=surface==='push'
        ?(id?`Selesaikan pembayaran sebelum ${details?.expiresAt?formatDateTimeWithOffset(details.expiresAt,locale,details.region,details.timezone):'batas waktu'}.`:`Complete payment by ${details?.expiresAt?formatDateTimeWithOffset(details.expiresAt,locale,details.region,details.timezone):'the deadline'}.`)
        :(id?'Pembayaran belum tercatat. Selesaikan sebelum batas waktu agar pesanan tetap tersedia.':'Payment has not been recorded. Complete it before the deadline to keep this order reserved.');
      break;
    case 'order-shipping-reminder-day':
    case 'order-shipping-reminder-soon':
      subject=id?`Batas pengiriman ${details?.orderCode??title}`:`Shipping deadline for ${details?.orderCode??title}`;
      line=details?.shippingDeadline
        ?(id?`Kirim pesanan paling lambat ${details.shippingDeadline}. ${event==='order-shipping-reminder-soon'?'Segera atur pengiriman atau hubungi pembeli jika ada kendala.':'Atur pengiriman sebelum batas waktu tersebut.'}`:`Ship this order by ${details.shippingDeadline}. ${event==='order-shipping-reminder-soon'?'Arrange shipment now or contact the buyer if anything is blocking it.':'Please arrange shipment before that time.'}`)
        :(id?'Atur pengiriman dan periksa batas waktu terbaru pada detail pesanan.':'Arrange shipment and check the order for its current ship-by time.');
      break;
    case 'order-received':
      subject=id?`${details?.orderCode??title} sudah diterima`:`${details?.orderCode??title} was delivered`;
      line=id?`${name||'Pembeli'} mengonfirmasi pesanan${cards?` berisi ${cards}`:''}. Penjualan selesai. ${details?.sellerPayoutAmount!==undefined&&details.currency?`${formatAmount(details.sellerPayoutAmount,details.currency,locale)} siap dicairkan.`:'Hasil penjualan siap dicairkan.'}`:`${name||'The buyer'} confirmed the order${cards?` of ${cards}`:''}. Your sale is complete. ${details?.sellerPayoutAmount!==undefined&&details.currency?`${formatAmount(details.sellerPayoutAmount,details.currency,locale)} is available to withdraw.`:'Your proceeds are available to withdraw.'}`;
      break;
    case 'order-auto-completed':
      subject=id?`Pesanan ${details?.orderCode??title} selesai`:`Order ${details?.orderCode??title} is complete`;
      line=orderEmailPerspectiveLine({event,locale:id?'id':'en',recipientRole:details?.recipientRole??'buyer',payout:details?.sellerPayoutAmount!==undefined&&details.currency?formatAmount(details.sellerPayoutAmount,details.currency,locale):undefined})??line;
      break;
    case 'order-cancelled':
      subject=id?`Pesanan ${details?.orderCode??title} dibatalkan`:`Order ${details?.orderCode??title} was cancelled`;
      line=orderEmailPerspectiveLine({event,locale:id?'id':'en',recipientRole:details?.recipientRole??'buyer',actorRole:details?.actorRole??(details?.recipientRole==='seller'?'buyer':'seller'),participant:name})??line;
      break;
    case 'order-expired':
      subject=id?`Pesanan ${details?.orderCode??title} berakhir`:`Order ${details?.orderCode??title} expired`;
      line=orderEmailPerspectiveLine({event,locale:id?'id':'en',recipientRole:details?.recipientRole??'buyer'})??line;
      break;
    case 'order-dispute-opened':
      subject=id?`Laporan masalah untuk ${details?.orderCode??title}`:`A problem was reported for ${details?.orderCode??title}`;
      line=id?`Pembeli melaporkan masalah dan meminta ${details?.requestedResolution==='RESHIP'?'pengiriman pengganti':'refund'}. Pesanan ditahan selama ditinjau.`:`The buyer reported a problem and requested ${details?.requestedResolution==='RESHIP'?'a replacement shipment':'a refund'}. The order is on hold while it is reviewed.`;break;
    case 'order-dispute-response':
      subject=id?`Tanggapan penjual untuk ${details?.orderCode??title}`:`Seller response for ${details?.orderCode??title}`;
      if(details?.message)line=id?'Penjual menambahkan tanggapan pada laporan Anda.':'The seller added a response to your report.';
      break;
    case 'order-dispute-resolved':{
      subject=id?`Keputusan pesanan ${details?.orderCode??title}`:`Decision for ${details?.orderCode??title}`;
      if(details?.disputeDecision){
        const refundTotal=(details?.refundAmount??0)+(details?.shippingRefund??0);
        const refund=refundTotal>0&&details?.currency?formatAmount(refundTotal,details.currency,locale):undefined;
        line=orderEmailPerspectiveLine({event,locale:id?'id':'en',recipientRole:details?.recipientRole??'buyer',decision:details.disputeDecision,refund})??line;
      }
      break;
    }
    case 'pro-activated':
      line=details?.membershipDays?(id?`Market Pro aktif selama ${details.membershipDays} hari. Manfaat keanggotaan sudah bisa digunakan.`:`Your Market Pro membership is active for ${details.membershipDays} days. Your benefits are ready to use.`):base.line;
      break;
    case 'pro-payment-expired':
    case 'pro-payment-failed':
    case 'pro-payment-review':
    case 'pro-expiring':
    case 'pro-expired':
      break;
    case 'pro-boost-credits-reminder':
      if(details?.itemCount&&details.itemCount>0){
        line=id
          ?`Anda masih memiliki ${details.itemCount} kredit Sorotan 3 hari gratis bulan ini. Gunakan pada listing aktif sebelum bulan berakhir.`
          :`You still have ${details.itemCount} free 3-day Spotlight ${details.itemCount===1?'credit':'credits'} remaining this month. Boost an active listing before the month resets.`;
      }
      break;
    case 'auction-bid-placed':
      subject=id?`Bid baru untuk ${title}${amount?`: ${amount}`:''}`:`New bid on ${title}${amount?`: ${amount}`:''}`;
      line=id?`${name||'Kolektor'} memasang bid${amount?` sebesar ${amount}`:''} pada lelang Anda.`:`${name||'A collector'} placed a${amount?` ${amount}`:''} bid on your auction.`;
      break;
    case 'auction-outbid':
      subject=id?`Bid Anda terlampaui pada ${title}`:`Outbid on ${title}`;
      line=id?`Bid tertinggi saat ini adalah ${amount||'lebih tinggi'}. Pasang bid baru sebelum lelang berakhir.`:`The current highest bid is now ${amount||'higher'}. Place a new bid before the auction ends.`;
      break;
    case 'auction-won':
      subject=id?`Anda memenangkan ${title}${amount?` (${amount})`:''}`:`You won ${title}${amount?` (${amount})`:''}`;
      line=id?`Selamat! Anda memenangkan lelang ini${amount?` pada harga ${amount}`:''}. Lanjutkan ke pembayaran untuk menyelesaikan pesanan.`:`Congratulations! You won this auction${amount?` at ${amount}`:''}. Proceed to checkout to complete your order.`;
      break;
    case 'auction-ended-seller':
      subject=id?`Lelang berakhir: ${title}`:`Auction ended: ${title}`;
      line=amount
        ?(id?`Lelang Anda berakhir dengan bid tertinggi ${amount}${name?` oleh ${name}`:''}.`:`Your auction ended with a winning bid of ${amount}${name?` by ${name}`:''}.`)
        :(id?'Lelang Anda berakhir tanpa ada bid. Anda dapat menawarkannya ulang kapan saja.':'Your auction ended with no bids. You can relist it any time.');
      break;
    case 'credits-topped-up':
      subject=id?`Kredit VivrePlay bertambah ${amount??''}`:`VivrePlay Credits added${amount?`: ${amount}`:''}`;
      line=id?`Saldo Kredit VivrePlay Anda telah bertambah${amount?` sebesar ${amount}`:''} dan siap digunakan untuk Market Pro, Boost, atau checkout.`:`Your VivrePlay Credits wallet has been topped up${amount?` by ${amount}`:''} and is ready for Market Pro, Boosts, and checkout.`;
      break;
    case 'pro-auto-renewed-credits':
      subject=id?'Market Pro diperpanjang otomatis pakai Kredit':'Market Pro auto-renewed with Credits';
      line=details?.membershipDays?(id?`Market Pro Anda diperpanjang otomatis selama ${details.membershipDays} hari menggunakan Kredit VivrePlay.`:`Your Market Pro membership was automatically renewed for ${details.membershipDays} days using VivrePlay Credits.`):base.line;
      break;
    case 'listing-boost-activated':
      subject=id?`Sorotan aktif untuk ${title}`:`Spotlight active for ${title}`;
      line=id?'Listing Anda kini diprioritaskan di bagian atas feed Market dengan lencana Unggulan.':'Your listing is now pinned near the top of the Market feed with a Featured badge.';
      break;
    case 'partner-application-received':
      subject=id?'Pendaftaran Partner & Consign VivrePlay diterima':'VivrePlay Partner & Consign application received';
      break;
    case 'partner-application-approved':
      subject=id?'Selamat! Pendaftaran Partner VivrePlay disetujui':'Approved: VivrePlay Partner & Consign';
      if(details?.message)line=details.message;
      break;
    case 'partner-application-declined':
      subject=id?'Pembaruan pendaftaran Partner VivrePlay':'Update on your VivrePlay Partner application';
      if(details?.message)line=details.message;
      break;
  }
  if((event==='order-received'||event==='order-auto-completed')&&details?.recipientRole==='seller')cta=id?'Lihat pencairan':'View payouts';
  return{...base,subject:subject.slice(0,150),line,cta};
}

export function renderMarketEmail(event:Event,listingTitle='Market listing',threadId='sample-market-thread',locale='en',recipient='navigator@example.com',theme?:'light'|'dark',details?:NotificationDetails):RenderedEmail{
  const id=locale.toLowerCase().startsWith('id');const message=personalizedCopy(event,details,listingTitle,id,locale);
  const base=getAppUrl().replace(/\/$/,'');const localizedBase=id?`${base}/id`:base;const isOrder=event.startsWith('order-');
  const isPro=event.startsWith('pro-');
  const watch=event==='wishlist-match'||event==='price-drop';
  const isAuction=event.startsWith('auction-')||event==='listing-boost-activated';
  const isWalletOrPartner=event==='credits-topped-up'||event.startsWith('partner-');
  const sellerPayoutNotice=(event==='order-received'||event==='order-auto-completed')&&details?.recipientRole==='seller';
  const url=sellerPayoutNotice?`${localizedBase}/market?profile=payouts`:event==='pro-boost-credits-reminder'?`${localizedBase}/market?panel=listings`:event==='pro-payment-pending'||event==='pro-payment-reminder'?`${localizedBase}/checkout/order/${encodeURIComponent(threadId)}`:isPro?`${localizedBase}/profile`:isAuction||watch?`${localizedBase}/market/${encodeURIComponent(threadId)}`:isWalletOrPartner?`${localizedBase}/market`:`${localizedBase}/market?activity=${isOrder?'orders':'offers'}${isOrder?`&order=${encodeURIComponent(threadId)}`:`&conversation=${encodeURIComponent(threadId)}`}`;
  const supportUrl=supportWhatsAppUrl(locale,isOrder?details?.orderCode:undefined);
  const title=escapeHtml(listingTitle);const listingHtml=isPro||isWalletOrPartner?'':`<p class="email-listing-title" style="margin:0 0 18px;color:#292b27;font-weight:700">${title}</p>`;const safeUrl=escapeHtml(url);const safeRecipient=escapeHtml(recipient);
  const payoutLink=sellerPayoutNotice?` <a class="email-link" href="${safeUrl}" style="color:#815510;text-decoration:underline">${id?'Lihat saldo dan riwayat pencairan':'View payout balance and history'}</a>`:'';
  const detail=eventDetail(event,details);
  const safeDetail=detail?escapeHtml(detail):'';
  const proHeadings:Partial<Record<Event,{en:string;id:string}>>={'pro-activated':{en:'Market Pro is active',id:'Market Pro aktif'},'pro-auto-renewed-credits':{en:'Market Pro renewed with Credits',id:'Market Pro diperpanjang pakai Kredit'},'pro-payment-pending':{en:'Your Market Pro checkout is ready',id:'Checkout Market Pro siap'},'pro-payment-reminder':{en:'Your Market Pro payment is due soon',id:'Batas pembayaran Market Pro segera berakhir'},'pro-payment-expired':{en:'Market Pro payment expired',id:'Pembayaran Market Pro kedaluwarsa'},'pro-payment-failed':{en:'Market Pro payment not completed',id:'Pembayaran Market Pro belum berhasil'},'pro-payment-review':{en:'Payment under review',id:'Pembayaran sedang diperiksa'},'pro-expiring':{en:'Market Pro ends soon',id:'Market Pro segera berakhir'},'pro-expired':{en:'Market Pro has ended',id:'Market Pro telah berakhir'},'pro-boost-credits-reminder':{en:'Unused Spotlight credits',id:'Kredit Sorotan belum terpakai'},'auction-bid-placed':{en:'New auction bid',id:'Bid lelang baru'},'auction-outbid':{en:'You were outbid',id:'Bid Anda terlampaui'},'auction-won':{en:'You won this auction',id:'Anda memenangkan lelang'},'auction-ended-seller':{en:'Your auction ended',id:'Lelang berakhir'},'credits-topped-up':{en:'Credits topped up',id:'Kredit ditambahkan'},'listing-boost-activated':{en:'Listing Spotlight active',id:'Sorotan Listing aktif'},'partner-application-received':{en:'Application received',id:'Pendaftaran diterima'},'partner-application-approved':{en:'Partner approved',id:'Partner disetujui'},'partner-application-declined':{en:'Application update',id:'Pembaruan pendaftaran'}};
  const eventHeading=proHeadings[event]?.[id?'id':'en']??(watch?(event==='price-drop'?(id?'Harga turun':'Price drop'):(id?'Kartu tersedia':'Wishlist match')):event==='order-dispute-opened'?(id?'Laporan masalah pesanan':'Order problem report'):event==='order-dispute-response'?(id?'Tanggapan penjual':'Seller response'):event==='order-dispute-resolved'?(id?'Keputusan laporan':'Report decision'):event==='order-payment-reminder'?(id?'Batas pembayaran segera berakhir':'Payment deadline reminder'):event==='order-shipping-reminder-day'?(id?'Pengingat pengiriman':'Shipping reminder'):event==='order-shipping-reminder-soon'?(id?'Batas pengiriman segera':'Shipping deadline soon'):event==='offer-unavailable'?(id?'Kartu terjual':'Cards sold'):event==='order-expired'?(id?'Pembayaran berakhir':'Payment expired'):event==='order-cancelled'?(id?'Pesanan dibatalkan':'Order cancelled'):event==='order-seller-paid'?(id?'Pesanan dibayar':'Order paid'):event==='order-shipped'?(id?'Pesanan dikirim':'Order shipped'):event==='order-tracking'?(id?'Status pengiriman':'Shipment status'):event==='order-paid'?(id?'Pembayaran diterima':'Payment received'):event==='order-received'?(id?'Pesanan diterima':'Delivery confirmed'):event==='order-auto-completed'?(id?'Pesanan selesai':'Order complete'):event==='new-offer'?(id?'Penawaran baru':'New offer'):event==='counteroffer'?(id?'Penawaran balik':'Counteroffer'):event==='accepted'?(id?'Penawaran diterima':'Offer accepted'):event==='declined'?(id?'Penawaran ditolak':'Offer declined'):event==='message'?(id?'Pesan baru':'New message'):event==='photo-request'?(id?'Permintaan foto':'Photo request'):(id?'Foto kartu dibagikan':'Card photos shared'));
  const summaryRows:Array<[string,string]>=[];
  if(event==='pro-activated'||event==='pro-auto-renewed-credits'){
    if(details?.orderCode)summaryRows.push([id?'Pembayaran':'Payment',details.orderCode]);
    if(details?.membershipDays)summaryRows.push([id?'Masa aktif':'Membership',id?`${details.membershipDays} hari`:`${details.membershipDays} days`]);
    if(details?.membershipEndsAt)summaryRows.push([id?'Berlaku sampai':'Active until',formatDateTimeWithOffset(details.membershipEndsAt,locale,details.region,details.timezone)]);
    if(details?.amount!==undefined&&details.currency)summaryRows.push([id?'Dibayar':'Paid',formatAmount(details.amount,details.currency,locale)]);
  }
  if((event.startsWith('auction-')||event==='listing-boost-activated'||event==='credits-topped-up')&&details){
    if(details.participant)summaryRows.push([id?'Kolektor':'Collector',details.participant]);
    if(details.amount!==undefined&&details.currency)summaryRows.push([event==='credits-topped-up'?(id?'Nominal kredit':'Credit amount'):(id?'Nominal':'Amount'),formatAmount(details.amount,details.currency,locale)]);
    if(details.expiresAt)summaryRows.push([event==='listing-boost-activated'?(id?'Sorotan berakhir':'Spotlight ends'):(id?'Lelang berakhir':'Auction ends'),formatDateTimeWithOffset(details.expiresAt,locale,details.region,details.timezone)]);
  }
  if((event==='pro-payment-pending'||event==='pro-payment-reminder')&&details){
    if(details.orderCode)summaryRows.push([id?'Pesanan':'Order',details.orderCode]);
    if(details.amount!==undefined&&details.currency)summaryRows.push([id?'Jumlah':'Amount',formatAmount(details.amount,details.currency,locale)]);
    if(details.expiresAt)summaryRows.push([id?'Batas pembayaran':'Payment deadline',formatDateTimeWithOffset(details.expiresAt,locale,details.region,details.timezone)]);
  }
  if((event==='pro-expiring'||event==='pro-expired')&&details?.membershipEndsAt)summaryRows.push([id?'Berakhir pada':'Ends at',formatDateTimeWithOffset(details.membershipEndsAt,locale,details.region,details.timezone)]);
  if(event==='pro-payment-expired'&&details?.expiresAt)summaryRows.push([id?'Batas pembayaran':'Payment deadline',formatDateTimeWithOffset(details.expiresAt,locale,details.region,details.timezone)]);
  if(event.startsWith('order-')&&details?.orderCode){
    summaryRows.push([id?'Pesanan':'Order',details.orderCode]);
    if(details.participant){const role=details.participantRole;const label=role==='seller'?(id?'Penjual':'Seller'):role==='cancelled-by'?(id?'Dibatalkan oleh':'Cancelled by'):(id?'Pembeli':'Buyer');summaryRows.push([label,details.participant]);}
    if(details.subtotal!==undefined&&details.currency)summaryRows.push([id?'Subtotal':'Subtotal',formatAmount(details.subtotal,details.currency,locale)]);
    if(details.courier)summaryRows.push([id?'Kurir':'Courier',details.courier]);
    if(event==='order-tracking'&&details.trackingStatus)summaryRows.push([id?'Status':'Status',trackingStatusLabel(details.trackingStatus,id)]);
    if(event==='order-tracking'&&details.trackingStatus==='delivered'&&details.reportDeadline)summaryRows.push([id?'Batas laporan':'Report by',formatDateTimeWithOffset(details.reportDeadline,locale,details.region,details.timezone)]);
    if(details.shippingFee!==undefined&&details.currency)summaryRows.push([id?'Ongkir':'Shipping',formatAmount(details.shippingFee,details.currency,locale)]);
    if(details.recipientRole==='seller'&&['order-seller-paid','order-received','order-auto-completed','order-dispute-resolved'].includes(event)&&details.sellerPayoutAmount!==undefined&&details.currency)summaryRows.push([event==='order-seller-paid'?(id?'Perkiraan hasil penjualan':'Estimated proceeds'):(id?'Siap dicairkan':'Available to withdraw'),formatAmount(details.sellerPayoutAmount,details.currency,locale)]);
    else if(details.amount!==undefined&&details.currency){const label=event==='order-payment-reminder'?(id?'Total yang perlu dibayar':'Amount due'):['order-paid','order-shipped','order-tracking','order-received','order-auto-completed'].includes(event)?(id?'Total dibayar':'Total paid'):(id?'Total pesanan':'Order total');summaryRows.push([label,formatAmount(details.amount,details.currency,locale)]);}
    if(details.city&&details.recipientRole==='seller')summaryRows.push([id?'Kota tujuan':'Destination',`${details.city}${details.postalCode?` ${details.postalCode}`:''}`]);
    if((event==='order-expired'||event==='order-payment-reminder')&&details.expiresAt)summaryRows.push([id?'Batas pembayaran':'Payment deadline',formatDateTimeWithOffset(details.expiresAt,locale,details.region,details.timezone)]);
    if(event==='order-seller-paid'||event==='order-shipping-reminder-day'||event==='order-shipping-reminder-soon')summaryRows.push([id?'Kirim paling lambat':'Ship by',details.shippingDeadline??shippingDeadlineFromPayment(undefined,locale)??'']);
    if(event==='order-dispute-opened'&&details.requestedResolution)summaryRows.push([id?'Solusi yang diminta':'Requested resolution',details.requestedResolution==='RESHIP'?(id?'Kirim pengganti':'Replacement shipment'):(id?'Refund':'Refund')]);
    if(event==='order-dispute-resolved'&&details.disputeDecision){const decisionLabels:Record<string,{en:string;id:string}>={FULL_REFUND:{en:'Full refund',id:'Refund penuh'},PARTIAL_REFUND:{en:'Partial refund',id:'Refund sebagian'},RESHIP:{en:'Replacement shipment',id:'Pengiriman pengganti'},NO_REFUND:{en:'No refund',id:'Tanpa refund'}};summaryRows.push([id?'Keputusan':'Decision',decisionLabels[details.disputeDecision]?.[id?'id':'en']??trackingStatusLabel(details.disputeDecision,id)]);}
    if(event==='order-dispute-resolved'&&(details.refundAmount||details.shippingRefund)&&details.currency)summaryRows.push([details.recipientRole==='seller'?(id?'Refund pembeli':'Buyer refund'):(id?'Refund Anda':'Your refund'),formatAmount((details.refundAmount??0)+(details.shippingRefund??0),details.currency,locale)]);
  }else if(['new-offer','counteroffer','accepted','declined','offer-unavailable'].includes(event)){
    if(details?.participant)summaryRows.push([id?'Dari':'From',details.participant]);
    if(details?.amount!==undefined&&details.currency)summaryRows.push([id?'Total penawaran':'Offer total',formatAmount(details.amount,details.currency,locale)]);
  }else if(event==='message'&&details?.participant)summaryRows.push([id?'Pengirim':'From',details.participant]);
  else if(event==='photo-shared'&&details?.photoCount){summaryRows.push([id?'Dibagikan oleh':'Shared by',details.participant|| (id?'Penjual':'Seller')],[id?'Jumlah foto':'Photos',String(details.photoCount)]);}
  else if(event==='photo-request'&&details?.participant)summaryRows.push([id?'Diminta oleh':'Requested by',details.participant]);
  if(watch&&details?.amount!==undefined&&details.currency)summaryRows.push([id?'Harga listing':'Listing price',formatAmount(details.amount,details.currency,locale)]);
  const summaryHtml=summaryRows.length?`<table role="presentation" class="email-summary" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;border:1px solid #dfe3e8;border-radius:8px;background:#f8f9fb;border-collapse:separate;border-spacing:0;overflow:hidden">${summaryRows.map(([label,value])=>`<tr><td style="padding:9px 12px;border-bottom:1px solid #e7e9ed;color:#697386;font-size:13px">${escapeHtml(label)}</td><td style="padding:9px 12px;border-bottom:1px solid #e7e9ed;color:#172033;font-size:13px;font-weight:700;text-align:right">${escapeHtml(value)}</td></tr>`).join('')}</table>`:'';
  const emailItems=isPro?[]:(details?.items??[]);
  const cardCount=emailItems.reduce((sum,item)=>sum+item.quantity,0);
  const itemsHeading=cardCount===1?(id?'Kartu':'Card'):id?`Kartu (${cardCount})`:`Cards (${cardCount})`;
  const itemRows=emailItems.map(item=>{const meta=[item.code,item.language,item.variant.replace(/\s*·\s*|\s+-\s+/g,', '),item.rarity,item.condition].filter(Boolean).join(', ');const lineTotal=item.unitAmount===undefined?undefined:item.unitAmount*item.quantity;const imageUrl=item.imageUrl?.startsWith('/')&&!item.imageUrl.startsWith('//')?`${base}${item.imageUrl}`:null;return `<tr>${imageUrl?`<td width="48" style="padding:10px 0 10px 12px;border-top:1px solid #e7e9ed;vertical-align:middle"><img src="${escapeHtml(imageUrl)}" width="44" height="61" alt="${escapeHtml(`${item.name} ${item.code}`)}" style="display:block;width:44px;height:61px;object-fit:cover;border-radius:3px"></td>`:''}<td style="padding:11px 12px;border-top:1px solid #e7e9ed;color:#292b27;font-size:13px;font-weight:700">${escapeHtml(`${item.quantity}× ${item.name}`)}<br><span style="color:#6f7169;font-size:11px;font-weight:400">${escapeHtml(meta)}</span></td><td style="padding:11px 12px;border-top:1px solid #e7e9ed;color:#292b27;font-size:13px;text-align:right;white-space:nowrap">${lineTotal!==undefined&&details?.currency?escapeHtml(formatAmount(lineTotal,details.currency,locale)):''}</td></tr>`}).join('');
  const itemHtml=itemRows?`<h2 class="email-items-heading" style="margin:22px 0 8px;color:#272c28;font-size:15px">${escapeHtml(itemsHeading)}</h2><table role="presentation" class="email-items" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;border:1px solid #e1dbcf;border-radius:8px;background:#f8f6f0;border-collapse:separate;border-spacing:0;overflow:hidden"><tbody>${itemRows}</tbody></table>`:'';
  const summaryText=summaryRows.map(([label,value])=>`${label}: ${value}`).join('\n');
  const itemsText=emailItems.map(item=>{const meta=[item.code,item.language,item.variant.replace(/\s*·\s*|\s+-\s+/g,', '),item.rarity,item.condition].filter(Boolean).join(', ');const price=item.unitAmount!==undefined&&details?.currency?`: ${formatAmount(item.unitAmount*item.quantity,details.currency,locale)}`:'';return`- ${item.quantity}× ${item.name} (${meta})${price}`}).join('\n');
  const preheader=[message.line,...summaryRows.map(([label,value])=>`${label}: ${value}`),...emailItems.slice(0,3).map(item=>`${item.quantity}× ${item.name}, ${item.code}`),detail].filter(Boolean).join(' | ');
  const footerCopy=id?'Email ini dikirim karena ada aktivitas Market di akun Anda':'You received this email because of activity on your Market account';
  const brandImage=`${base}/brand/vivreplay-compass.png`;
  const lightCss='.email-bg{background:#f1eee6!important;color:#292b27!important}.email-card{background:#fffdf8!important;border-color:#e1dbcf!important;color:#292b27!important}.email-summary,.email-items{background:#f8f6f0!important;border-color:#e1dbcf!important}.email-summary td,.email-items td{background:#f8f6f0!important;color:#292b27!important;border-color:#e7e2d7!important}.email-title,.email-items-heading{color:#272c28!important}.email-lede{color:#625f56!important}.email-listing-title{color:#292b27!important}.email-detail{background:#f7f4ec!important;border-color:#e1dbcf!important;color:#45463f!important}.email-header{background:#f5efe2!important;border-bottom-color:#c99b3c!important}.email-brand-name{color:#272c28!important}.email-brand-divider{color:#8d887e!important}.email-market-name{color:#896318!important}.email-footer{background:#f7f4ec!important;color:#625f56!important}.email-muted{color:#777267!important}.email-link{color:#815510!important}.email-button{background:#b8791d!important;color:#fffdf7!important}';
  const darkCss='.email-bg{background:#10171d!important;color:#e8e7e1!important}.email-card{background:#182129!important;border-color:#303b43!important;color:#e8e7e1!important}.email-summary,.email-items{background:#182129!important;border-color:#303b43!important}.email-summary td,.email-items td{background:#182129!important;color:#e8e7e1!important;border-color:#303b43!important}.email-title,.email-items-heading{color:#f3f0e8!important}.email-lede{color:#c5c7c2!important}.email-listing-title{color:#e8e7e1!important}.email-detail{background:#202932!important;border-color:#34404a!important;color:#e8e7e1!important}.email-header{background:#182129!important;border-bottom-color:#d8a63b!important}.email-brand-name{color:#f3f0e8!important}.email-brand-divider{color:#9aa5a9!important}.email-market-name{color:#e6bd70!important}.email-footer{background:#141c23!important;color:#bdc4c3!important}.email-muted{color:#a0aaa9!important}.email-link{color:#e6bd70!important}.email-button{background:#d69b36!important;color:#171b1e!important}';
  const emailTheme=theme==='light'||theme==='dark'?theme:'auto';
  const themeCss=emailTheme==='dark'?darkCss:emailTheme==='light'?lightCss:`@media(prefers-color-scheme:dark){${darkCss}}`;
  const colorScheme=emailTheme==='auto'?'light dark':emailTheme;
  const html=`<!doctype html><html lang="${id?'id':'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${colorScheme}"><meta name="supported-color-schemes" content="${colorScheme}"><title>${escapeHtml(message.subject)}</title><style>:root{color-scheme:${colorScheme};supported-color-schemes:${colorScheme}}${themeCss}</style></head><body class="email-bg" style="margin:0;padding:28px 14px;background:#f1eee6;color:#292b27;font:16px/1.5 Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all">${escapeHtml(preheader.slice(0,180))}</div><main class="email-card" style="max-width:620px;margin:0 auto;background:#fffdf8;border:1px solid #e1dbcf;border-radius:10px;overflow:hidden"><header class="email-header" style="padding:22px 28px;background:#f5efe2;border-bottom:2px solid #c99b3c"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="vertical-align:middle;padding-right:10px"><img src="${escapeHtml(brandImage)}" width="34" height="34" alt="VivrePlay" style="display:block;width:34px;height:34px"></td><td class="email-brand-name" style="vertical-align:middle;color:#272c28;font-size:19px;font-weight:700;letter-spacing:-.03em">VivrePlay</td><td class="email-brand-divider" style="vertical-align:middle;padding:0 10px;color:#8d887e;font-size:20px;font-weight:400">|</td><td class="email-market-name" style="vertical-align:middle;color:#896318;font-size:14px;font-weight:700">Market</td></tr></table></header><section style="padding:28px 30px 30px"><h1 class="email-title" style="margin:0 0 10px;color:#272c28;font-size:25px;line-height:1.25;letter-spacing:-.025em">${escapeHtml(eventHeading)}</h1><p class="email-lede" style="margin:0 0 6px;color:#625f56">${escapeHtml(message.line)}${payoutLink}</p>${listingHtml}${summaryHtml}${itemHtml}${safeDetail?`<p class="email-detail" style="margin:0 0 20px;padding:12px 14px;border:1px solid #e1dbcf;border-radius:6px;background:#f7f4ec;color:#45463f;font-size:14px;font-weight:600">${safeDetail}</p>`:''}<p style="margin:22px 0 0"><a class="email-button" style="display:inline-block;padding:12px 20px;background:#b8791d;color:#fffdf7;text-decoration:none;border-radius:6px;font-size:15px;font-weight:700" href="${safeUrl}">${escapeHtml(message.cta)}</a></p></section><footer class="email-footer" style="padding:18px 30px;background:#f7f4ec;color:#625f56;font-size:12px"><p style="margin:0 0 6px">${escapeHtml(footerCopy)}</p><p style="margin:0 0 8px;line-height:1.8"><a class="email-link" href="${localizedBase}/help" style="color:#815510;text-decoration:none">${id?'Pusat bantuan':'Help Center'}</a>&nbsp;&nbsp;<a class="email-link" href="${localizedBase}/faq" style="color:#815510;text-decoration:none">FAQ</a>&nbsp;&nbsp;<a class="email-link" href="${localizedBase}/legal/terms" style="color:#815510;text-decoration:none">${id?'Syarat':'Terms'}</a>&nbsp;&nbsp;<a class="email-link" href="${localizedBase}/legal/refund" style="color:#815510;text-decoration:none">${id?'Pengembalian dana':'Refunds'}</a>&nbsp;&nbsp;<a class="email-link" href="${localizedBase}/legal/privacy" style="color:#815510;text-decoration:none">${id?'Privasi':'Privacy'}</a></p><p class="email-muted" style="margin:0;color:#777267">${id?'Dikirim ke':'Sent to'} ${safeRecipient} &nbsp;&nbsp;<a class="email-link" href="mailto:${DEFAULT_SUPPORT_EMAIL}" style="color:#815510;text-decoration:underline">${DEFAULT_SUPPORT_EMAIL}</a> &nbsp;&nbsp;<a class="email-link" href="${escapeHtml(supportUrl)}" style="color:#815510;text-decoration:underline">WhatsApp +62 878-9266-0993</a></p></footer></main></body></html>`;
  const text=`${message.subject}\n\n${message.line}${isPro?'':`\n\n${listingTitle}`}${summaryText?`\n\n${summaryText}`:''}${itemsText?`\n\n${itemsHeading}\n${itemsText}`:''}${detail?`\n\n${detail}`:''}\n\n${message.cta}: ${url}\n\n${footerCopy}\n${id?'Dikirim ke':'Sent to'} ${recipient}\n${DEFAULT_SUPPORT_EMAIL}\nWhatsApp: +62 878-9266-0993`;
  return{subject:message.subject,html,text,from:DEFAULT_EMAIL_FROM,replyTo:`VivrePlay Support <${DEFAULT_SUPPORT_EMAIL}>`};
}

async function sendRenderedMarketEmail(to:string,event:Event,listingTitle:string,threadId:string,locale:string,theme?:'light'|'dark',details?:NotificationDetails){
  const apiKey=process.env.RESEND_API_KEY;if(!apiKey)throw new Error('Email delivery is not configured. RESEND_API_KEY is missing.');
  const rendered=renderMarketEmail(event,listingTitle,threadId,locale,to,theme,details);
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({from:rendered.from,to:[to],reply_to:rendered.replyTo,subject:rendered.subject,text:rendered.text,html:rendered.html,tags:[{name:'category',value:`market-${event}`}]})});
  if(!response.ok)throw new Error(`Email delivery failed (${response.status}).`);
  return response.json().catch(()=>({}));
}

export async function sendMarketTestEmail(to:string,event:Event,locale='en',theme?:'light'|'dark',recipientRole:'buyer'|'seller'='buyer'){
  return sendRenderedMarketEmail(to,event,'Monkey.D.Luffy (119)','sample-market-thread',locale,theme,sampleNotificationDetails(event,locale,recipientRole));
}

export function sampleNotificationDetails(event:Event,locale='en',recipientRole:'buyer'|'seller'='buyer'):NotificationDetails{
  const id=locale.toLowerCase().startsWith('id');
  const items:NotificationItem[]=[{name:'Monkey.D.Luffy',code:'OP05-119',language:'JP',variant:'Alt art, p1',rarity:'SEC',condition:'NM',quantity:1,unitAmount:175000},{name:'Monkey.D.Luffy',code:'OP05-119',language:'EN',variant:'Standard',rarity:'SEC',condition:'NM',quantity:1,unitAmount:75000}];
  if(event==='pro-activated'||event==='pro-auto-renewed-credits')return{membershipDays:30,amount:24900,currency:'IDR'};
  if(event==='credits-topped-up')return{amount:100000,currency:'IDR'};
  if(event==='listing-boost-activated')return{amount:10000,currency:'IDR',expiresAt:new Date(Date.now()+3*24*60*60*1000).toISOString()};
  if(event.startsWith('auction-'))return{participant:id?'Dimas':'Dimas Pratama',amount:250000,currency:'IDR',expiresAt:new Date(Date.now()+24*60*60*1000).toISOString()};
  if(event==='pro-payment-pending'||event==='pro-payment-reminder')return{amount:19900,currency:'IDR',expiresAt:new Date(Date.now()+2*60*60*1000).toISOString(),orderCode:'VPM-KREH2VS2VQ'};
  if(event.startsWith('order-'))return{orderCode:'VPM-KREH2VS2VQ',amount:285000,currency:'IDR',subtotal:250000,shippingFee:35000,sellerPayoutAmount:246250,recipientRole,actorRole:event==='order-cancelled'?(recipientRole==='buyer'?'seller':'buyer'):undefined,courier:'J&T EZ',trackingNumber:event==='order-tracking'?'JP1234567890':undefined,trackingStatus:event==='order-tracking'?'delivered':undefined,city:'Jakarta Pusat',postalCode:'10110',shippingDeadline:['order-seller-paid','order-shipping-reminder-day','order-shipping-reminder-soon'].includes(event)?shippingDeadlineFromPayment(new Date().toISOString(),locale):undefined,reportDeadline:event==='order-tracking'?new Date(Date.now()+36*60*60*1000).toISOString():undefined,expiresAt:event==='order-payment-reminder'||event==='order-expired'?new Date(Date.now()+20*60*1000).toISOString():undefined,reportReason:event==='order-dispute-opened'?(id?'Satu kartu tiba dengan sudut yang rusak.':'One card arrived with a damaged corner.'):undefined,requestedResolution:event==='order-dispute-opened'?'REFUND':undefined,disputeDecision:event==='order-dispute-resolved'?'PARTIAL_REFUND':undefined,refundAmount:event==='order-dispute-resolved'?75000:undefined,decisionNote:event==='order-dispute-resolved'?(id?'Refund sebesar jumlah kartu yang terdampak sudah dicatat.':'A refund for the affected card amount has been recorded.'):undefined,itemCount:2,items,participant:id?'Raka':'Raka Viantoni',participantRole:event==='order-paid'?'seller':event==='order-cancelled'?'cancelled-by':recipientRole==='buyer'?'seller':'buyer'};
  if(event==='new-offer'||event==='counteroffer'||event==='accepted'||event==='declined'||event==='offer-unavailable')return{participant:id?'Dimas':'Dimas Pratama',amount:250000,currency:'IDR',itemCount:2,items};
  if(event==='message')return{participant:id?'Dimas':'Dimas Pratama',message:id?'Bisa kirim foto bagian belakang kartunya?':'Could you send a photo of the back of the card?',itemCount:2,items};
  if(event==='photo-request')return{participant:id?'Dimas':'Dimas Pratama',itemCount:2,items};
  if(event==='photo-shared')return{participant:id?'Dimas':'Dimas Pratama',photoCount:3,itemCount:2,items};
  return{};
}

function itemCount(value:string|null|undefined){
  try{const items=JSON.parse(value||'[]') as Array<{quantity?:number}>;return items.reduce((sum,item)=>sum+(Number.isFinite(item.quantity)?Number(item.quantity):0),0)}catch{return undefined}
}

async function notificationItems(value:string|null|undefined):Promise<NotificationItem[]>{
  const raw:Array<{printingId:string;quantity:number;unitAmount?:number;condition?:string}>=[];
  try{const parsed=JSON.parse(value||'[]') as unknown;if(!Array.isArray(parsed))return[];for(const value of parsed){if(!value||typeof value!=='object')continue;const item=value as {printingId?:unknown;quantity?:unknown;unitAmount?:unknown;condition?:unknown};if(typeof item.printingId!=='string'||!Number.isInteger(item.quantity)||Number(item.quantity)<1)continue;raw.push({printingId:item.printingId,quantity:Number(item.quantity),unitAmount:Number.isSafeInteger(item.unitAmount)?Number(item.unitAmount):undefined,condition:typeof item.condition==='string'?item.condition:undefined});if(raw.length===12)break}}catch{return[]}
  let cards=new Map<string,{name:string;code:string;language:string;variant:string;rarity:string;imageUrl:string|null}>();
  try{cards=await marketCardThumbnails(raw.map(item=>item.printingId)).then(result=>new Map([...result].map(([id,card])=>[id,{name:card.name,code:card.code,language:card.language,variant:card.variant,rarity:card.rarity,imageUrl:card.imageUrl}])))}catch(error){console.error('market_notification_cards_failed',error instanceof Error?error.message:'unknown error')}
  return raw.map(item=>{const card=cards.get(item.printingId);return{name:card?.name??'Card',code:card?.code??item.printingId,language:card?.language??'',variant:card?.variant??'',rarity:card?.rarity,condition:item.condition,quantity:item.quantity,imageUrl:card?.imageUrl,unitAmount:Number.isSafeInteger(item.unitAmount)&&Number(item.unitAmount)>0?Number(item.unitAmount):undefined}});
}

async function notificationDetails(event:Event,reference:string,locale='en',profileId?:string,timezone='Asia/Jakarta',region='ID'):Promise<NotificationDetails|undefined>{
  if(event==='pro-activated'){
    const row=await db().prepare("SELECT o.details,o.amount,o.currency,p.pro_expires_at AS membershipEndsAt FROM checkout_orders o JOIN profiles p ON p.id=o.buyer_id WHERE o.id=? AND o.kind='PRO' AND o.status IN ('PAID','COMPLETED')").bind(reference).first<{details:string|null;amount:number;currency:string;membershipEndsAt:string|null}>();
    if(!row)return undefined;
    try{return{membershipDays:Number((JSON.parse(row.details||'{}') as {durationDays?:number}).durationDays)||undefined,amount:row.amount,currency:row.currency,orderCode:`VPM-${reference.slice(0,8).toUpperCase()}`,membershipEndsAt:row.membershipEndsAt??undefined}}catch{return undefined}
  }
  if(event==='pro-expiring'||event==='pro-expired'){
    const row=await db().prepare('SELECT pro_expires_at AS membershipEndsAt FROM profiles WHERE id=?').bind(profileId??'').first<{membershipEndsAt:string|null}>();
    return row?.membershipEndsAt?{membershipEndsAt:row.membershipEndsAt}:undefined;
  }
  if(event==='pro-payment-expired'){
    const row=await db().prepare("SELECT expires_at AS expiresAt FROM checkout_orders WHERE id=? AND kind='PRO'").bind(reference).first<{expiresAt:string|null}>();
    return row?.expiresAt?{expiresAt:row.expiresAt}:undefined;
  }
  if(event==='pro-payment-pending'||event==='pro-payment-reminder'){
    const row=await db().prepare("SELECT expires_at AS expiresAt,details,amount,currency FROM checkout_orders WHERE id=? AND kind='PRO'").bind(reference).first<{expiresAt:string|null;details:string|null;amount:number;currency:string}>();
    if(!row)return undefined;
    let orderDetails:Record<string,unknown>={};try{const parsed=JSON.parse(row.details||'{}') as unknown;if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))orderDetails=parsed as Record<string,unknown>}catch{}
    return{amount:row.amount,currency:row.currency,expiresAt:typeof orderDetails.ipaymuPaymentExpiresAt==='string'?orderDetails.ipaymuPaymentExpiresAt:row.expiresAt??undefined,orderCode:`VPM-${reference.slice(0,8).toUpperCase()}`};
  }
  if(event==='wishlist-match'||event==='price-drop'){const row=await db().prepare('SELECT amount,currency,items,printing_id AS printingId,quantity FROM listings WHERE id=?').bind(reference).first<{amount:number;currency:string;items:string|null;printingId:string;quantity:number}>();if(row)return{amount:row.amount,currency:row.currency,items:await notificationItems(row.items||JSON.stringify([{printingId:row.printingId,quantity:row.quantity}]))};return undefined;}
  if(event.startsWith('order-')){
    const row=await db().prepare(`SELECT o.id,o.buyer_id AS buyerId,o.seller_id AS sellerId,o.listing_id AS listingId,o.amount,o.currency,o.items,o.details,o.subtotal,o.expires_at AS expiresAt,o.shipping_fee AS shippingFee,o.seller_net_amount AS sellerPayoutAmount,COALESCE(o.paid_at,o.fulfilled_at) AS paidAt,o.updated_at AS updatedAt,o.delivered_at AS deliveredAt,COALESCE(b.display_name,'Buyer') AS buyer,COALESCE(s.display_name,'Seller') AS seller,d.reason AS reportReason,d.requested_resolution AS requestedResolution,d.decision AS disputeDecision,d.decision_note AS decisionNote,d.refund_amount AS refundAmount,d.shipping_refund AS shippingRefund
      FROM checkout_orders o LEFT JOIN profiles b ON b.id=o.buyer_id LEFT JOIN profiles s ON s.id=o.seller_id LEFT JOIN market_disputes d ON d.order_id=o.id WHERE o.id=?`).bind(reference).first<{id:string;buyerId:string;sellerId:string|null;listingId:string|null;amount:number;currency:string;items:string;details:string|null;subtotal:number;expiresAt:string|null;shippingFee:number;sellerPayoutAmount:number|null;paidAt:string|null;updatedAt:string;deliveredAt:string|null;buyer:string;seller:string;reportReason:string|null;requestedResolution:string|null;disputeDecision:string|null;decisionNote:string|null;refundAmount:number|null;shippingRefund:number|null}>();
    if(!row)return undefined;
    let shipping:{courierName?:string;courierServiceName?:string;trackingNumber?:string;tracking_number?:string;waybillId?:string;waybill_id?:string;trackingStatus?:string;city?:string;postalCode?:string;cancelledByRole?:string}|undefined;try{shipping=JSON.parse(row.details||'{}') as typeof shipping}catch{}
    let listingTitle:string|undefined;
    try{
      const parsed=JSON.parse(row.items||'[]') as Array<{listingId?:unknown}>;
      const listingIds=[...new Set((Array.isArray(parsed)?parsed:[]).map(item=>typeof item?.listingId==='string'?item.listingId:row.listingId).filter((id):id is string=>Boolean(id)))];
      if(listingIds.length){const listings=(await db().prepare(`SELECT id,title FROM listings WHERE id IN (${listingIds.map(()=>'?').join(',')})`).bind(...listingIds).all<{id:string;title:string}>()).results;const titlesById=new Map(listings.map(listing=>[listing.id,listing.title]));const titles=listingIds.map(id=>titlesById.get(id)).filter((title):title is string=>Boolean(title));if(titles.length)listingTitle=titles.length>1?`${titles.slice(0,2).join(' + ')}${titles.length>2?` + ${titles.length-2} more listings`:''}`:titles[0];}
    }catch(error){console.error('market_notification_listing_title_failed',error instanceof Error?error.message:'unknown error')}
    const reportDeadline=row.deliveredAt?new Date(new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(row.deliveredAt)?row.deliveredAt:`${row.deliveredAt.replace(' ','T')}Z`).getTime()+48*60*60*1000).toISOString():undefined;
    const recipientRole:NotificationDetails['recipientRole']=profileId===row.buyerId?'buyer':'seller';
    const participantEvents=['order-paid','order-seller-paid','order-cancelled','order-expired','order-received','order-auto-completed','order-dispute-opened','order-dispute-response','order-dispute-resolved','order-shipping-reminder-day','order-shipping-reminder-soon'];
    const participant=participantEvents.includes(event)?(profileId===row.buyerId?row.seller:row.buyer):undefined;
    const participantRole:NotificationDetails['participantRole']=event==='order-cancelled'?'cancelled-by':profileId===row.buyerId?'seller':'buyer';
    const actorRole=event==='order-cancelled'?(shipping?.cancelledByRole==='buyer'?'buyer':shipping?.cancelledByRole==='seller'?'seller':recipientRole==='buyer'?'seller':'buyer'):undefined;
    return{orderCode:`VPM-${row.id.slice(0,8).toUpperCase()}`,listingTitle,amount:row.amount,currency:row.currency,subtotal:row.subtotal,shippingFee:row.shippingFee,sellerPayoutAmount:row.sellerPayoutAmount??undefined,recipientRole,actorRole,itemCount:itemCount(row.items),items:await notificationItems(row.items),participant,participantRole,courier:[shipping?.courierName,shipping?.courierServiceName].filter(Boolean).join(' '),trackingNumber:shipping?.trackingNumber??shipping?.tracking_number??shipping?.waybillId??shipping?.waybill_id,trackingStatus:shipping?.trackingStatus as string|undefined,city:shipping?.city,postalCode:shipping?.postalCode,expiresAt:row.expiresAt??undefined,shippingDeadline:['order-seller-paid','order-shipping-reminder-day','order-shipping-reminder-soon'].includes(event)?shippingDeadlineFromPayment(row.paidAt??row.updatedAt,locale,timezone,region):undefined,reportDeadline,reportReason:row.reportReason?.trim().slice(0,900),requestedResolution:row.requestedResolution??undefined,disputeDecision:row.disputeDecision??undefined,refundAmount:row.refundAmount??undefined,shippingRefund:row.shippingRefund??undefined,decisionNote:row.decisionNote??undefined,message:event==='order-dispute-response'?await db().prepare('SELECT seller_response AS response FROM market_disputes WHERE order_id=?').bind(reference).first<{response:string|null}>().then(response=>response?.response?.trim().slice(0,900)):undefined};
  }
  if(event==='new-offer'||event==='counteroffer'||event==='accepted'||event==='declined'||event==='offer-unavailable'){
    if(event==='accepted'||event==='declined'){
      const kind=event==='accepted'?'OFFER_ACCEPTED':'OFFER_DECLINED';
      const response=await db().prepare(`SELECT o.amount,o.currency,o.items,p.display_name AS participant FROM listing_offer_messages m
        JOIN listing_offers o ON o.id=m.offer_id LEFT JOIN profiles p ON p.id=m.actor_id
        WHERE m.thread_id=? AND m.kind=? ORDER BY m.created_at DESC,m.rowid DESC LIMIT 1`).bind(reference,kind).first<{amount:number;currency:string;items:string;participant:string|null}>();
      if(response)return{amount:response.amount,currency:response.currency,itemCount:itemCount(response.items),items:await notificationItems(response.items),participant:response.participant??undefined};
    }
    const row=await db().prepare(`SELECT o.amount,o.currency,o.items,p.display_name AS participant FROM listing_offers o LEFT JOIN profiles p ON p.id=o.actor_id
      WHERE o.id=? OR COALESCE(o.thread_id,o.id)=? ORDER BY o.created_at DESC,o.rowid DESC LIMIT 1`).bind(reference,reference).first<{amount:number;currency:string;items:string;participant:string|null}>();
    if(!row)return undefined;
    return{amount:row.amount,currency:row.currency,itemCount:itemCount(row.items),items:await notificationItems(row.items),participant:row.participant??undefined};
  }
  if(event==='message'||event==='photo-request'||event==='photo-shared'){
    const row=await db().prepare(`SELECT m.kind,m.body,p.display_name AS participant,(SELECT COUNT(*) FROM listing_offer_attachments a WHERE a.message_id=m.id) AS photoCount
      FROM listing_offer_messages m LEFT JOIN profiles p ON p.id=m.actor_id WHERE m.thread_id=? ORDER BY m.created_at DESC,m.rowid DESC LIMIT 1`).bind(reference).first<{kind:string;body:string|null;participant:string|null;photoCount:number}>();
    if(!row)return undefined;
    const message=row.body?.trim().replace(/\s+/g,' ').slice(0,220);
    const offer=await db().prepare(`SELECT o.items,o.amount,o.currency FROM listing_offers o WHERE COALESCE(o.thread_id,o.id)=? ORDER BY o.created_at DESC,o.rowid DESC LIMIT 1`).bind(reference).first<{items:string;amount:number;currency:string}>();
    return{participant:row.participant??undefined,message:message||undefined,photoCount:row.photoCount||undefined,itemCount:offer?itemCount(offer.items):undefined,items:offer?await notificationItems(offer.items):undefined,amount:offer?.amount,currency:offer?.currency};
  }
  return undefined;
}

const encoder=new TextEncoder();
const buffer=(bytes:Uint8Array)=>bytes.slice().buffer as ArrayBuffer;
const b64url=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function fromB64url(value:string){const normalized=value.replace(/-/g,'+').replace(/_/g,'/');const raw=atob(normalized+'='.repeat((4-normalized.length%4)%4));return Uint8Array.from(raw,char=>char.charCodeAt(0));}
function join(...parts:Uint8Array[]){const output=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));let offset=0;for(const part of parts){output.set(part,offset);offset+=part.length;}return output;}
async function hmac(keyBytes:Uint8Array,data:Uint8Array){const key=await crypto.subtle.importKey('raw',buffer(keyBytes),{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',key,buffer(data)));}
async function expand(prk:Uint8Array,info:Uint8Array,length:number){let previous=new Uint8Array();const output=new Uint8Array(length);let offset=0;for(let counter=1;offset<length;counter++){previous=await hmac(prk,join(previous,info,new Uint8Array([counter])));const take=Math.min(previous.length,length-offset);output.set(previous.subarray(0,take),offset);offset+=take;}return output;}
async function encryptedPayload(subscription:{p256dh:string;auth:string},payload:string){
  const uaPublic=fromB64url(subscription.p256dh);const authSecret=fromB64url(subscription.auth);
  const uaKey=await crypto.subtle.importKey('raw',buffer(uaPublic),{name:'ECDH',namedCurve:'P-256'},false,[]);
  const serverPair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const serverPublic=new Uint8Array(await crypto.subtle.exportKey('raw',serverPair.publicKey));
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:uaKey},serverPair.privateKey,256));
  const prkKey=await hmac(authSecret,shared);
  const keyInfo=join(encoder.encode('WebPush: info\0'),uaPublic,serverPublic);
  const ikm=await expand(prkKey,keyInfo,32);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const prk=await hmac(salt,ikm);
  const cek=await expand(prk,encoder.encode('Content-Encoding: aes128gcm\0'),16);
  const nonce=await expand(prk,encoder.encode('Content-Encoding: nonce\0'),12);
  const plaintext=join(encoder.encode(payload),new Uint8Array([2]));
  const aesKey=await crypto.subtle.importKey('raw',buffer(cek),{name:'AES-GCM'},false,['encrypt']);
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:buffer(nonce),tagLength:128},aesKey,buffer(plaintext)));
  const recordSize=new Uint8Array([0,0,16,0]);
  return join(salt,recordSize,new Uint8Array([serverPublic.length]),serverPublic,ciphertext);
}
async function deliverPush(profileId:string,event:Event,listingTitle:string,threadId:string,locale:string,details?:NotificationDetails){
    const vapidPublic=env.VAPID_PUBLIC_KEY;const privateJwk=env.VAPID_PRIVATE_JWK;
  if(!vapidPublic||!privateJwk)return;
  try{
    const subscriptions=(await db().prepare('SELECT id,endpoint,p256dh,auth FROM market_push_subscriptions WHERE profile_id=?').bind(profileId).all<{id:string;endpoint:string;p256dh:string;auth:string}>()).results;
    if(!subscriptions.length)return;
    const id=locale?.toLowerCase().startsWith('id')?'id':'en';const message=personalizedCopy(event,details,listingTitle,id==='id',id,'push');
    const isOrder=event.startsWith('order-');
    const extra=eventDetail(event,details);
    const watch=event==='wishlist-match'||event==='price-drop';
    const payload=JSON.stringify({title:message.subject,body:[message.line,extra].filter(Boolean).join(' - ').slice(0,240),url:event.startsWith('pro-')?'/profile':watch?`/market/${encodeURIComponent(threadId)}`:`/market?activity=${isOrder?'orders':'offers'}${isOrder?`&order=${encodeURIComponent(threadId)}`:`&conversation=${encodeURIComponent(threadId)}`}`,tag:`market-${event}-${threadId}`});
    const vapid=JSON.parse(privateJwk) as JsonWebKey;const signingKey=await crypto.subtle.importKey('jwk',vapid,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
    const authorization=async(endpoint:string)=>{
      const audience=new URL(endpoint).origin;const header=b64url(encoder.encode(JSON.stringify({typ:'JWT',alg:'ES256'})));
      const body=b64url(encoder.encode(JSON.stringify({aud:audience,exp:Math.floor(Date.now()/1000)+12*60*60,sub:'mailto:hello@vivreplay.com'})));
      const unsigned=`${header}.${body}`;const signature=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signingKey,encoder.encode(unsigned)));
      return `vapid t=${unsigned}.${b64url(signature)}, k=${vapidPublic}`;
    };
    await Promise.all(subscriptions.map(async subscription=>{
      try{
        const body=await encryptedPayload(subscription,payload);
        const response=await fetch(subscription.endpoint,{method:'POST',headers:{Authorization:await authorization(subscription.endpoint),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream','TTL':'2419200'},body});
        if(response.status===404||response.status===410)await db().prepare('DELETE FROM market_push_subscriptions WHERE id=?').bind(subscription.id).run();
        else if(!response.ok)console.error('market_push_delivery_failed',response.status);
      }catch(error){console.error('market_push_delivery_failed',error instanceof Error?error.message:'unknown error');}
    }));
  }catch(error){console.error('market_push_delivery_failed',error instanceof Error?error.message:'unknown error');}
}

export async function sendMarketEmail(profileId:string,event:Event,listingTitle:string,threadId:string,overrideDetails?:Partial<NotificationDetails>){
  try{
    const recipient=await db().prepare(`SELECT u.email,p.locale,p.region,p.timezone FROM profiles p JOIN user u ON u.id=p.auth_subject WHERE p.id=?`).bind(profileId).first<{email:string;locale:string;region:string;timezone:string}>();
    if(!recipient||!recipient.email)return false;
    let details:NotificationDetails|undefined;
    try{details=await notificationDetails(event,threadId,recipient.locale??'en',profileId,recipient.timezone||'Asia/Jakarta',recipient.region||'ID')}catch(error){console.error('market_notification_details_failed',error instanceof Error?error.message:'unknown error')}
    details={...details,...overrideDetails,region:recipient.region||'ID',timezone:recipient.timezone||'Asia/Jakarta'};
    const displayTitle=event.startsWith('order-')?details.listingTitle??listingTitle:listingTitle;
    await deliverPush(profileId,event,displayTitle,threadId,recipient.locale??'en',details);
    if(event==='order-paid'){
      const { notifyAdminsPush } = await import('@/lib/server/admin-push');
      await notifyAdminsPush({
        title: 'New Paid Market Order',
        body: displayTitle,
        url: '/admin?section=orders',
        tag: `admin-${event}-${threadId}`,
      });
    }
    await sendRenderedMarketEmail(recipient.email,event,displayTitle,threadId,recipient.locale??'en',undefined,details);
    return true;
  }catch(error){console.error('market_email_delivery_failed',error instanceof Error?error.message:'unknown error');return false}
}

export async function sendMarketEmailOnce(profileId:string,event:Event,listingTitle:string,reference:string,eventKey:string,overrideDetails?:Partial<NotificationDetails>){
  const database=db();
  const prior=await database.prepare(`SELECT state,updated_at AS updatedAt FROM market_pro_email_events WHERE profile_id=? AND event_key=?`).bind(profileId,eventKey).first<{state:string;updatedAt:string}>();
  if(prior?.state==='SENT')return false;
  const updatedTime=prior?Date.parse(`${prior.updatedAt.replace(' ','T')}Z`):NaN;
  const recent=Number.isFinite(updatedTime)&&updatedTime>Date.now()-10*60*1000;
  if(recent&&(prior?.state==='SENDING'||prior?.state==='FAILED'))return false;
  if(!prior)await database.prepare(`INSERT OR IGNORE INTO market_pro_email_events (profile_id,event_key,state) VALUES (?,?,'PENDING')`).bind(profileId,eventKey).run();
  const claim=await database.prepare(`UPDATE market_pro_email_events SET state='SENDING',updated_at=CURRENT_TIMESTAMP WHERE profile_id=? AND event_key=? AND (state='PENDING' OR (state='FAILED' AND updated_at<datetime('now','-10 minutes')) OR (state='SENDING' AND updated_at<datetime('now','-10 minutes')))`).bind(profileId,eventKey).run();
  if(!claim.meta.changes)return false;
  const sent=await sendMarketEmail(profileId,event,listingTitle,reference,overrideDetails);
  await database.prepare(`UPDATE market_pro_email_events SET state=?,updated_at=CURRENT_TIMESTAMP WHERE profile_id=? AND event_key=? AND state='SENDING'`).bind(sent?'SENT':'FAILED',profileId,eventKey).run();
  return sent;
}
