// Tema claro/oscuro. Se carga antes de pintar la página para evitar parpadeos.
(function () {
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  function saved() { try { return localStorage.getItem('pa-theme') || 'auto'; } catch (e) { return 'auto'; } }
  function apply() {
    var choice = saved(), dark = choice === 'dark' || (choice === 'auto' && media.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = dark ? '#0e1014' : '#f4f5f8';
  }
  apply();
  media.addEventListener('change', apply);
  window.paTheme = { get: saved, set: function (v) { try { localStorage.setItem('pa-theme', v); } catch (e) {} apply(); } };
})();
