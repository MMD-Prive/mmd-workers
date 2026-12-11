(() => {
  const model = new URLSearchParams(location.search).get('model_profile');
  if (!model || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(model)) return;
  const target = new URL('model-profile.html',document.baseURI);
  target.searchParams.set('model',model);
  const booking = new URLSearchParams(location.search).get('booking');
  if (booking && /^[a-z0-9][a-z0-9_.:-]{0,159}$/i.test(booking)) target.searchParams.set('booking',booking);
  location.replace(target);
})();
