// The home page search field: send the words to the search page, in the hash, so the server never sees them.
document.getElementById('home-search')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = document.getElementById('home-q').value.trim();
  location.href = '/search/' + (q ? '#q=' + encodeURIComponent(q) : '');
});
