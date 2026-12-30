/* Address map pin (task C8). Leaflet is bundled in static/vendor/leaflet.
   Tiles come from MAP_TILE_URL in config.py (OpenStreetMap = development placeholder until O4). */
(function () {
  "use strict";
  var el = document.getElementById("pick-map");
  if (!el || !window.L) return;
  var latIn = document.getElementById("lat"), lngIn = document.getElementById("lng");
  var latM = document.getElementById("lat-m"), lngM = document.getElementById("lng-m");
  var statusEl = document.getElementById("zone-status");
  var pinLat = parseFloat(el.dataset.pinLat), pinLng = parseFloat(el.dataset.pinLng);
  var hasPin = !isNaN(pinLat) && !isNaN(pinLng);
  var map = L.map(el).setView(hasPin ? [pinLat, pinLng] : [parseFloat(el.dataset.lat), parseFloat(el.dataset.lng)],
                              hasPin ? 16 : parseInt(el.dataset.zoom, 10));
  L.tileLayer(el.dataset.tiles, { attribution: el.dataset.attribution, maxZoom: 19 }).addTo(map);
  var marker = null, seq = 0, timer = null;

  function setStatus(text, cls) { statusEl.textContent = text; statusEl.className = "zone-status " + (cls || ""); }
  function checkZone(lat, lng) {
    var mine = ++seq; setStatus("Checking delivery area…", ""); clearTimeout(timer);
    timer = setTimeout(function () {
      fetch(el.dataset.zoneUrl + "?lat=" + lat + "&lng=" + lng, { headers: { Accept: "application/json" } })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (mine !== seq) return;
          if (d.serviceable) setStatus("✓ " + (d.zone_name || "We deliver here") + ". " + (d.message || ""), "ok");
          else setStatus("✗ " + (d.message || "Outside delivery area."), "bad");
        })
        .catch(function () { if (mine === seq) setStatus("Could not check the area now. Saving will check again.", "warn"); });
    }, 250);
  }
  function place(lat, lng, pan) {
    lat = Math.round(lat * 1e6) / 1e6; lng = Math.round(lng * 1e6) / 1e6;
    latIn.value = lat; lngIn.value = lng;
    if (latM) latM.value = lat; if (lngM) lngM.value = lng;
    if (!marker) {
      marker = L.marker([lat, lng], { draggable: true }).addTo(map);
      marker.on("dragend", function () { var p = marker.getLatLng(); place(p.lat, p.lng, false); });
    } else { marker.setLatLng([lat, lng]); }
    if (pan) map.setView([lat, lng], Math.max(map.getZoom(), 16));
    checkZone(lat, lng);
  }
  map.on("click", function (e) { place(e.latlng.lat, e.latlng.lng, false); });
  if (hasPin) place(pinLat, pinLng, false);

  function manual() {
    var a = parseFloat(latM.value), b = parseFloat(lngM.value);
    if (!isNaN(a) && !isNaN(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180) place(a, b, true);
  }
  if (latM && lngM) { latM.addEventListener("change", manual); lngM.addEventListener("change", manual); }
  var gps = document.getElementById("use-my-location");
  if (gps) gps.addEventListener("click", function () {
    if (!navigator.geolocation) { setStatus("Your browser cannot share your location.", "warn"); return; }
    setStatus("Finding your location…", "");
    navigator.geolocation.getCurrentPosition(function (p) { place(p.coords.latitude, p.coords.longitude, true); },
      function () { setStatus("Could not get your location. Tap the map instead.", "warn"); },
      { enableHighAccuracy: true, timeout: 10000 });
  });
})();
