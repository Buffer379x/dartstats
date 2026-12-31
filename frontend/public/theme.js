// Runs before the first paint so the page never flashes in the wrong theme.
// A separate file because the Content-Security-Policy forbids inline scripts.
;(function () {
  try {
    var choice = localStorage.getItem('dartstats.theme')
    var dark =
      choice === 'dark' || (choice !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
    document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#151716' : '#F3F4F2')
  } catch (e) {
    // The app applies the theme itself a moment later.
  }
})()
