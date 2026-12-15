import type { GeoPoint, Photo, Place } from '../types'

/**
 * Hand-picked places, so naming works before the full list has loaded and so
 * well-known spots that are not towns (Coorg, Spiti, Pangong Lake) keep their
 * usual names. [name, state or country, country, lat, lon]. States and
 * countries are spelled as in the full list, so the two never disagree.
 */
const CURATED: Array<[string, string, string, number, number]> = [
  ['Munnar', 'Kerala', 'India', 10.0889, 77.0595],
  ['Thekkady', 'Kerala', 'India', 9.6031, 77.1615],
  ['Varkala', 'Kerala', 'India', 8.7379, 76.7163],
  ['Kochi', 'Kerala', 'India', 9.9312, 76.2673],
  ['Alappuzha', 'Kerala', 'India', 9.4981, 76.3388],
  ['Thiruvananthapuram', 'Kerala', 'India', 8.5241, 76.9366],
  ['Bengaluru', 'Karnataka', 'India', 12.9716, 77.5946],
  ['Mysuru', 'Karnataka', 'India', 12.2958, 76.6394],
  ['Coorg', 'Karnataka', 'India', 12.4244, 75.7382],
  ['Hampi', 'Karnataka', 'India', 15.335, 76.46],
  ['Mumbai', 'Maharashtra', 'India', 19.076, 72.8777],
  ['Pune', 'Maharashtra', 'India', 18.5204, 73.8567],
  ['Delhi', 'Delhi', 'India', 28.6139, 77.209],
  ['Gurugram', 'Haryana', 'India', 28.4595, 77.0266],
  ['Jaipur', 'Rajasthan', 'India', 26.9124, 75.7873],
  ['Udaipur', 'Rajasthan', 'India', 24.5854, 73.7125],
  ['Jodhpur', 'Rajasthan', 'India', 26.2389, 73.0243],
  ['Agra', 'Uttar Pradesh', 'India', 27.1767, 78.0081],
  ['Varanasi', 'Uttar Pradesh', 'India', 25.3176, 82.9739],
  ['Hyderabad', 'Telangana', 'India', 17.385, 78.4867],
  ['Chennai', 'Tamil Nadu', 'India', 13.0827, 80.2707],
  ['Puducherry', 'Puducherry', 'India', 11.9416, 79.8083],
  ['Ooty', 'Tamil Nadu', 'India', 11.4102, 76.695],
  ['Kolkata', 'West Bengal', 'India', 22.5726, 88.3639],
  ['Darjeeling', 'West Bengal', 'India', 27.041, 88.2663],
  ['Ahmedabad', 'Gujarat', 'India', 23.0225, 72.5714],
  ['Panaji', 'Goa', 'India', 15.4909, 73.8278],
  ['Calangute', 'Goa', 'India', 15.5439, 73.7553],
  ['Palolem', 'Goa', 'India', 15.01, 74.0232],
  ['Manali', 'Himachal Pradesh', 'India', 32.2432, 77.1892],
  ['Shimla', 'Himachal Pradesh', 'India', 31.1048, 77.1734],
  ['Rishikesh', 'Uttarakhand', 'India', 30.0869, 78.2676],
  ['Leh', 'Ladakh', 'India', 34.1526, 77.5771],
  ['Srinagar', 'Jammu and Kashmir', 'India', 34.0837, 74.7973],
  ['Kasol', 'Himachal Pradesh', 'India', 32.0099, 77.3149],
  ['Spiti', 'Himachal Pradesh', 'India', 32.2276, 78.0711],
  ['Pangong Lake', 'Ladakh', 'India', 33.758, 78.667],
  ['Nubra Valley', 'Ladakh', 'India', 34.6, 77.55],
  ['Havelock Island', 'Andaman and Nicobar', 'India', 11.9761, 92.9876],
  ['Kathmandu', 'Nepal', 'Nepal', 27.7172, 85.324],
  ['Colombo', 'Sri Lanka', 'Sri Lanka', 6.9271, 79.8612],
  ['Dubai', 'UAE', 'UAE', 25.2048, 55.2708],
  ['Singapore', 'Singapore', 'Singapore', 1.3521, 103.8198],
  ['Bangkok', 'Thailand', 'Thailand', 13.7563, 100.5018],
  ['Phuket', 'Thailand', 'Thailand', 7.8804, 98.3923],
  ['Bali', 'Indonesia', 'Indonesia', -8.4095, 115.1889],
  ['Kuala Lumpur', 'Malaysia', 'Malaysia', 3.139, 101.6869],
  ['Hanoi', 'Vietnam', 'Vietnam', 21.0278, 105.8342],
  ['Tokyo', 'Japan', 'Japan', 35.6762, 139.6503],
  ['Kyoto', 'Japan', 'Japan', 35.0116, 135.7681],
  ['Seoul', 'South Korea', 'South Korea', 37.5665, 126.978],
  ['Hong Kong', 'Hong Kong', 'Hong Kong', 22.3193, 114.1694],
  ['Sydney', 'New South Wales', 'Australia', -33.8688, 151.2093],
  ['Melbourne', 'Victoria', 'Australia', -37.8136, 144.9631],
  ['London', 'England', 'United Kingdom', 51.5072, -0.1276],
  ['Edinburgh', 'Scotland', 'United Kingdom', 55.9533, -3.1883],
  ['Paris', 'France', 'France', 48.8566, 2.3522],
  ['Nice', 'France', 'France', 43.7102, 7.262],
  ['Amsterdam', 'Netherlands', 'Netherlands', 52.3676, 4.9041],
  ['Berlin', 'Germany', 'Germany', 52.52, 13.405],
  ['Munich', 'Germany', 'Germany', 48.1351, 11.582],
  ['Zurich', 'Switzerland', 'Switzerland', 47.3769, 8.5417],
  ['Interlaken', 'Switzerland', 'Switzerland', 46.6863, 7.8632],
  ['Vienna', 'Austria', 'Austria', 48.2082, 16.3738],
  ['Prague', 'Czechia', 'Czechia', 50.0755, 14.4378],
  ['Rome', 'Italy', 'Italy', 41.9028, 12.4964],
  ['Florence', 'Italy', 'Italy', 43.7696, 11.2558],
  ['Venice', 'Italy', 'Italy', 45.4408, 12.3155],
  ['Milan', 'Italy', 'Italy', 45.4642, 9.19],
  ['Barcelona', 'Spain', 'Spain', 41.3874, 2.1686],
  ['Madrid', 'Spain', 'Spain', 40.4168, -3.7038],
  ['Lisbon', 'Portugal', 'Portugal', 38.7223, -9.1393],
  ['Athens', 'Greece', 'Greece', 37.9838, 23.7275],
  ['Santorini', 'Greece', 'Greece', 36.3932, 25.4615],
  ['Istanbul', 'Turkey', 'Turkey', 41.0082, 28.9784],
  ['Cairo', 'Egypt', 'Egypt', 30.0444, 31.2357],
  ['Cape Town', 'South Africa', 'South Africa', -33.9249, 18.4241],
  ['Nairobi', 'Kenya', 'Kenya', -1.2921, 36.8219],
  ['New York', 'New York', 'USA', 40.7128, -74.006],
  ['Boston', 'Massachusetts', 'USA', 42.3601, -71.0589],
  ['Chicago', 'Illinois', 'USA', 41.8781, -87.6298],
  ['San Francisco', 'California', 'USA', 37.7749, -122.4194],
  ['Los Angeles', 'California', 'USA', 34.0522, -118.2437],
  ['Seattle', 'Washington', 'USA', 47.6062, -122.3321],
  ['Austin', 'Texas', 'USA', 30.2672, -97.7431],
  ['Miami', 'Florida', 'USA', 25.7617, -80.1918],
  ['Las Vegas', 'Nevada', 'USA', 36.1699, -115.1398],
  ['Honolulu', 'Hawaii', 'USA', 21.3069, -157.8583],
  ['Toronto', 'Ontario', 'Canada', 43.6532, -79.3832],
  ['Vancouver', 'British Columbia', 'Canada', 49.2827, -123.1207],
  ['Mexico City', 'Mexico', 'Mexico', 19.4326, -99.1332],
  ['Rio de Janeiro', 'Brazil', 'Brazil', -22.9068, -43.1729],
  ['Buenos Aires', 'Argentina', 'Argentina', -34.6037, -58.3816],
  ['Lima', 'Peru', 'Peru', -12.0464, -77.0428],
]

const STOP_RADIUS_KM = 25

export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

interface Entry {
  name: string
  area: string
  country: string
  lat: number
  lon: number
  /** log10 of the population, rounded; 3 when unknown */
  size: number
}

/** a hand-picked place counts as a town of about 100,000 */
const CURATED_SIZE = 5

const curatedEntries = (): Entry[] =>
  CURATED.map(([name, area, country, lat, lon]) => ({ name, area, country, lat, lon, size: CURATED_SIZE }))

let entries: Entry[] = curatedEntries()
let loading: Promise<void> | null = null

/**
 * Loads the full offline place list (GeoNames: about 29,000 places, every
 * place in India and every town of 15,000+ elsewhere). It ships with the app
 * as its own chunk and loads only when a photo has a location, so the first
 * screen stays light. Nothing about the photos is sent anywhere.
 */
export function loadPlaceNames(): Promise<void> {
  loading ??= import('./placesData')
    .then(({ PLACES_DATA }) => {
      const full = parsePlaces(PLACES_DATA)
      entries = [...full, ...mergeCurated(full)]
    })
    .catch((err) => {
      loading = null
      throw err
    })
  return loading
}

function parsePlaces(data: string): Entry[] {
  const out: Entry[] = []
  let country = ''
  let states: string[] = []
  let lat = 0
  let lon = 0
  for (const line of data.split('\n')) {
    const f = line.split('\t')
    if (f[0].startsWith('@')) {
      country = f[1]
      states = f[2] ? f[2].split('|') : []
      lat = 0
      lon = 0
      continue
    }
    lat += +f[1]
    lon += +f[2]
    out.push({ name: f[0], area: f[3] ? states[+f[3]] : country, country, lat: lat / 1000, lon: lon / 1000, size: +f[4] || 3 })
  }
  return out
}

/** Hand-picked places that the full list does not already have. */
function mergeCurated(full: Entry[]): Entry[] {
  return curatedEntries().filter((c) => !full.some((e) => e.name === c.name && Math.abs(e.lat - c.lat) < 0.5 && distanceKm(c, e) < 15))
}

/**
 * How far a place's name carries: about 2 km for a village, 8 km for a town of
 * 100,000, 16 km for a city of a million and 24 km for ten million. Big
 * cities carry further so their own districts are not named for a suburb.
 */
const reachKm = (size: number) => (size <= 5 ? 2 + 3 * (Math.max(size, 3) - 3) : 8 + 8 * (size - 5))

/**
 * The place a point belongs to. Distance is measured against each place's
 * reach, so a spot 4 km from a big city's centre is named for the city rather
 * than for a village 1 km away. Nothing is named past three times a place's
 * reach (15 km at least, 45 km at most), so a point in the middle of nowhere
 * is left for the user to name.
 */
export function nameFor(geo: GeoPoint): { name: string; area: string; country: string } | null {
  let best: Entry | null = null
  let bestScore = Infinity
  let bestKm = Infinity
  const latWindow = 0.5 // degrees, about 55 km, wider than any reach
  for (const e of entries) {
    if (Math.abs(e.lat - geo.lat) > latWindow) continue
    const km = distanceKm(geo, e)
    const score = km / reachKm(e.size)
    if (score < bestScore) {
      bestScore = score
      bestKm = km
      best = e
    }
  }
  if (!best) return null
  const limit = Math.min(45, Math.max(15, 3 * reachKm(best.size)))
  return bestKm <= limit ? { name: best.name, area: best.area, country: best.country } : null
}

/**
 * Walks the located photos in time order and starts a new stop whenever the
 * camera has moved more than STOP_RADIUS_KM from the current one. Returning
 * to an earlier stop makes a new entry, so the order of the journey survives.
 */
export function findPlaces(photos: Photo[]): Place[] {
  const located = photos.filter((p) => p.geo).sort((a, b) => a.takenAt - b.takenAt)
  const stops: Array<{ center: GeoPoint; photos: Photo[] }> = []
  for (const p of located) {
    const cur = stops[stops.length - 1]
    if (cur && distanceKm(cur.center, p.geo!) <= STOP_RADIUS_KM) {
      cur.photos.push(p)
      const n = cur.photos.length
      cur.center = { lat: cur.center.lat + (p.geo!.lat - cur.center.lat) / n, lon: cur.center.lon + (p.geo!.lon - cur.center.lon) / n }
    } else {
      stops.push({ center: { ...p.geo! }, photos: [p] })
    }
  }
  const places: Place[] = []
  for (const s of stops) {
    const named = nameFor(s.center)
    const prev = places[places.length - 1]
    const name = named?.name ?? ''
    // two neighbouring stops that resolve to the same name are one place
    if (prev && name && prev.name === name) {
      prev.photoIds.push(...s.photos.map((p) => p.id))
      prev.end = s.photos[s.photos.length - 1].takenAt
      continue
    }
    places.push({
      name,
      area: named?.area ?? '',
      country: named?.country ?? '',
      geo: s.center,
      photoIds: s.photos.map((p) => p.id),
      start: s.photos[0].takenAt,
      end: s.photos[s.photos.length - 1].takenAt,
    })
  }
  return places
}
