/* 接管 Android PWA Web Share Target 的图片分享请求 */
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method === 'POST' && url.pathname === '/share-image') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData()
          const file = formData.get('image')
          if (file && typeof file !== 'string') {
            const cache = await caches.open('shibei-share-cache')
            const response = new Response(file, {
              headers: {
                'content-type': file.type || 'image/png',
                'x-shared-at': String(Date.now()),
              },
            })
            await cache.put('/__shared-image__', response)
          }
        } catch (err) {
          console.error('[sw-share] 接收分享图片失败:', err)
        }
        return Response.redirect('/ledger?shared=1', 303)
      })(),
    )
  }
})
