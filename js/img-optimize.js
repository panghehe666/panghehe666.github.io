/**
 * Blog image loading optimizations:
 * - loading="lazy" for below-the-fold images
 * - decoding="async"
 * - 不再把 /img/ 改写为 jsDelivr（大陆访问不稳定，改用同源 GitHub Pages）
 * - 万一图片加载失败，清除 src 让它回退到同源原始地址重试
 */
(function () {
  function restoreOrigin(img) {
    var src = img.getAttribute('src') || '';
    var cdn = 'https://cdn.jsdelivr.net/gh/panghehe666/panghehe666.github.io@master';
    if (src.indexOf(cdn) === 0) {
      var restored = src.slice(cdn.length);
      if (img.dataset.originTried) return;
      img.dataset.originTried = '1';
      img.setAttribute('src', restored);
    }
  }

  function optimizeImages() {
    var imgs = document.querySelectorAll(
      '.post-container img, article img, .post-content img'
    );

    imgs.forEach(function (img, index) {
      // Lazy-load all except the first couple (likely above the fold)
      if (index > 0) {
        img.setAttribute('loading', 'lazy');
      }
      img.setAttribute('decoding', 'async');

      // 旧版本可能已经被缓存改写成 jsDelivr：回退同源地址
      restoreOrigin(img);

      if (!img.dataset.imgFallbackBound) {
        img.dataset.imgFallbackBound = '1';
        img.addEventListener('error', function () { restoreOrigin(img); });
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', optimizeImages);
  } else {
    optimizeImages();
  }
})();
