import { cache } from "react"
import { listRegions } from "@lib/data/regions"
import { listIndiaRegions } from "@lib/constants/india-region"

const BASE_SUPPORTED_COUNTRIES = ["in", "us", "gb", "sg", "ae", "ca", "au"]

/**
 * Get a list of valid country codes from active Medusa regions + base supported international routes
 */
export const getValidCountries = cache(async (): Promise<string[]> => {
  let regions = listIndiaRegions()
  try {
    const fetched = await listRegions()
    if (fetched.length > 0) regions = fetched
  } catch {
    // fallback to India region
  }

  const countries = regions
    .flatMap((region) => region.countries || [])
    .map((country) => country.iso_2?.toLowerCase())
    .filter(Boolean) as string[]

  return Array.from(new Set([...BASE_SUPPORTED_COUNTRIES, ...countries]))
})

/**
 * Check if a country code is valid
 */
export async function isValidCountry(countryCode: string): Promise<boolean> {
  const validCountries = await getValidCountries()
  return validCountries.includes(countryCode.toLowerCase())
}
