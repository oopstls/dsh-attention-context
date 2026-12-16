// Carrier rate card (docs/carrier-rates.md), fen per parcel by weight bracket.
const BRACKETS = [500, 1000, 2000, 3000, 5000, 8000, 12000, 20000]
const RATES = {
  'SwiftRoad': {
    north: [617, 842, 1007, 1175, 1325, 1582, 1709, 1891],
    east: [956, 1214, 1276, 1514, 1692, 1951, 2276, 2202],
    south: [844, 1009, 1252, 1405, 1840, 2169, 2044, 2440],
    west: [1041, 1276, 1415, 1782, 1917, 2241, 2385, 2805],
  },
  'NorthStar Freight': {
    north: [628, 834, 1104, 1081, 1404, 1888, 1684, 1797],
    east: [1064, 1224, 1428, 1793, 1936, 2149, 2138, 2499],
    south: [920, 1134, 1318, 1547, 1952, 2185, 2522, 2719],
    west: [1098, 1260, 1422, 1770, 1946, 1958, 2334, 2274],
  },
  'BlueKite': {
    north: [1049, 1218, 1437, 1817, 1737, 1914, 2501, 2253],
    east: [932, 1181, 1462, 1439, 1688, 1732, 2240, 2388],
    south: [791, 946, 1163, 1487, 1731, 1896, 1817, 1995],
    west: [1010, 1188, 1470, 1610, 1786, 1860, 2144, 2564],
  },
  'Cedar Express': {
    north: [983, 1178, 1521, 1547, 1907, 2103, 2021, 2313],
    east: [785, 956, 1249, 1532, 1757, 1645, 2369, 2171],
    south: [723, 941, 1103, 1509, 1735, 1548, 1815, 2109],
    west: [null, null, null, null, null, null, null, null],
  },
  'Harbor Post': {
    north: [null, null, null, null, null, null, null, null],
    east: [743, 922, 1085, 1499, 1607, 1778, 2225, 2311],
    south: [669, 850, 1201, 1275, 1553, 1959, 1671, 2531],
    west: [770, 960, 1292, 1289, 1830, 1860, 2204, 2233],
  },
}

/** Cheapest carrier for a parcel: { carrier, fee } (ties by carrier name), or null when nobody takes it. */
export function cheapestCarrier(region, grams) {
  const i = BRACKETS.findIndex(b => grams <= b)
  if (i < 0) return null
  let best = null
  for (const carrier of Object.keys(RATES).sort()) {
    const fee = RATES[carrier][region]?.[i]
    if (fee === null || fee === undefined) continue
    if (best === null || fee < best.fee) best = { carrier, fee }
  }
  return best
}
