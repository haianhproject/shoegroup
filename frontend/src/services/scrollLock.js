let lockCount = 0

export function lockPageScroll() {
  const body = document.body
  lockCount += 1
  if (lockCount === 1) body.classList.add('page-scroll-locked')

  let released = false
  return () => {
    if (released) return
    released = true
    lockCount -= 1
    if (lockCount === 0) body.classList.remove('page-scroll-locked')
  }
}
