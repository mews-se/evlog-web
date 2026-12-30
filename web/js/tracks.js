// lines and circles on the globe, for the two maps behind the overview

const rad = Math.PI / 180
const earth = 6371.0088

// the times in seconds, and a quarter without a point is where one drive ended
export function split([times = [], lats = [], lons = []]) {
  const lines = []
  let line = [], last = null
  times.forEach((at, i) => {
    if (last != null && at - last > 600) {
      lines.push(line)
      line = []
    }
    line.push([lats[i], lons[i]])
    last = at
  })
  lines.push(line)
  return lines.filter(points => points.length > 1)
}

export function distance([lat1, lon1], [lat2, lon2]) {
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2
  return 2 * earth * Math.asin(Math.sqrt(a))
}

// a circle on the ground, which is not one on the map
export function circle([lat, lon], km) {
  const reach = km / earth, s = Math.sin(lat * rad), c = Math.cos(lat * rad)
  return Array.from({ length: 361 }, (_, bearing) => {
    const to = Math.asin(s * Math.cos(reach) + c * Math.sin(reach) * Math.cos(bearing * rad))
    const east = Math.atan2(Math.sin(bearing * rad) * Math.sin(reach) * c, Math.cos(reach) - s * Math.sin(to))
    return [to / rad, lon + east / rad]
  })
}
