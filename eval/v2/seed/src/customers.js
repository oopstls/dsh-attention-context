// Customers. Customer: { id, name, tier: 'standard' | 'gold' | 'platinum', region }
import { AppError, invalid, notFound } from './errors.js'

export const TIERS = ['standard', 'gold', 'platinum']
export const REGIONS = ['north', 'east', 'south', 'west']

export function addCustomer(store, customer) {
  if (!/^C\d{4}$/.test(customer.id ?? '')) throw invalid(`bad customer id ${customer.id}`)
  if (store.customers.has(customer.id)) throw new AppError('DUPLICATE', `customer ${customer.id} exists`)
  const tier = customer.tier ?? 'standard'
  if (!TIERS.includes(tier)) throw invalid(`bad tier ${tier}`)
  const region = customer.region ?? 'east'
  if (!REGIONS.includes(region)) throw invalid(`bad region ${region}`)
  const record = { id: customer.id, name: customer.name ?? customer.id, tier, region }
  store.customers.set(record.id, record)
  return record
}

export function getCustomer(store, id) {
  const customer = store.customers.get(id)
  if (!customer) throw notFound('customer', id)
  return customer
}

export function setTier(store, id, tier) {
  if (!TIERS.includes(tier)) throw invalid(`bad tier ${tier}`)
  const customer = getCustomer(store, id)
  customer.tier = tier
  return customer
}
