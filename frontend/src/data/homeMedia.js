// Ảnh cục bộ dùng cho các bộ sưu tập trên trang chủ.
import heroSneakers from '../../img/hero-sneakers.jpg'
import heroRunning from '../../img/hero-running.jpg'
import heroSale from '../../img/hero-sale.jpg'
import promoSale from '../../img/promo-sale.jpg'
import categoryRunning from '../../img/category-running.jpg'
import categoryBasketball from '../../img/category-basketball.jpg'
import categoryTraining from '../../img/category-training.jpg'

export const homeMedia = {
  hero: { sneakers: heroSneakers, running: heroRunning, sale: heroSale },
  promo: {
    running: '/catalog-images/sp0013-nike-running-mesh-red-black-do.jpg',
    basketball: '/catalog-images/sp0012-jordan-high-white-blue-trang.jpg',
    sale: promoSale,
  },
  categories: [categoryRunning, categoryBasketball, categoryTraining],
}
