/* Order tracking (task C7): refreshes status every few seconds and moves the driver pin. */
(function () {
  "use strict";
  var box = document.getElementById("tracker");
  if (!box) return;
  var url = box.dataset.statusUrl, finished = box.dataset.finished === "true";
  var mapEl = document.getElementById("track-map"), map = null, driverMarker = null;

  function showMap(loc) {
    if (!window.L || !mapEl || !loc) return;
    document.getElementById("map-card").hidden = false;
    var dest = [parseFloat(mapEl.dataset.destLat), parseFloat(mapEl.dataset.destLng)];
    if (!map) {
      map = L.map(mapEl).setView([loc.lat, loc.lng], 15);
      L.tileLayer(mapEl.dataset.tiles, { attribution: mapEl.dataset.attribution, maxZoom: 19 }).addTo(map);
      L.marker(dest).addTo(map).bindPopup("Your delivery address");
      driverMarker = L.circleMarker([loc.lat, loc.lng], { radius: 9, color: "#0b7a5b", fillColor: "#f59e0b", fillOpacity: 1, weight: 3 }).addTo(map);
      map.fitBounds([dest, [loc.lat, loc.lng]], { padding: [40, 40], maxZoom: 16 });
    } else { driverMarker.setLatLng([loc.lat, loc.lng]); }
  }
  if (mapEl && mapEl.dataset.lat) showMap({ lat: parseFloat(mapEl.dataset.lat), lng: parseFloat(mapEl.dataset.lng) });

  function render(d) {
    var label = document.getElementById("track-label"); if (label) label.textContent = d.label;
    var badge = document.querySelector("#track-badge .badge"); if (badge) { badge.className = "badge badge-" + d.status; badge.textContent = d.label; }
    document.querySelectorAll(".timeline li").forEach(function (li) {
      var i = parseInt(li.dataset.step, 10); li.className = i < d.step ? "done" : (i === d.step ? "current" : "");
    });
    var otp = document.getElementById("otp-card");
    if (otp) { otp.hidden = !d.delivery_otp; document.getElementById("otp-value").textContent = d.delivery_otp || ""; }
    var drv = document.getElementById("driver-card");
    if (drv && d.driver) { drv.hidden = false; document.getElementById("driver-name").textContent = d.driver.name; }
    showMap(d.driver_location);
  }
  function poll() {
    fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
      .then(function (d) { render(d); if (d.finished) { setTimeout(function () { window.location.reload(); }, 1200); return; } setTimeout(poll, 5000); })
      .catch(function () { setTimeout(poll, 10000); });
  }
  if (!finished) setTimeout(poll, 3000);
})();
