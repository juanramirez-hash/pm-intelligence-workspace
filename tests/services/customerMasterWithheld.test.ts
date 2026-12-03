// CU-001: GET /api/data/customers goes to every user with no brand scope. It no longer sends the personal
// or commercial fields that no screen reads: email, phone, whatsapp, tax_id, primary_contact, price_level.

import { describe, expect, it } from 'vitest'

import {
  WITHHELD_CUSTOMER_FIELDS,
  loadCustomerMasterDataset,
} from '../../server/services/customerReadService.js'
import { DATASET_RESPONSE_FORMAT_VERSION } from '../../server/services/datasetCacheService.js'

function pool(row: Record<string, unknown>) {
  const queries: string[] = []

  return {
    queries,
    query: async (text: string) => {
      queries.push(text)

      return text.includes('FROM customers')
        ? { rows: [row] }
        : { rows: [{ file_name: 'clientes.xlsx', uploaded_at: '2026-12-01T00:00:00Z', ignored_rows: 0 }] }
    },
  }
}

const ROW = {
  internal_id: '1', customer_id: 'C-1', name: 'Cliente Uno', is_duplicate: false, category: 'A', sales_rep: 'Beto', sales_rep_location: 'CDMX',
  assigned_kam: 'Ana', last_sale_date: '2026-11-01', inactive_date: null, location: 'CDMX', has_physical_location: true, department: null,
  specialty_brands: 'UNV', previous_sales_rep: null, customer_registration_form: null, service_segment: 'Premium', catalog_delivered: true,
  registration_date: '2020-01-01', portal_access_blocked: false, contact_letter: null, billing_version: '4.0', sales_classification: 'A',
  frequency_classification: 'B', purchase_amount_classification: 'C', permanent_free_local_shipping: false,
}

describe('CU-001 customer master: fields that are no longer sent', () => {
  it('the six fields are not read from the table', async () => {
    const database = pool(ROW)

    await loadCustomerMasterDataset(database)

    const select = database.queries.find((text) => text.includes('FROM customers'))!

    expect(WITHHELD_CUSTOMER_FIELDS).toEqual(['email', 'phone', 'whatsapp', 'tax_id', 'primary_contact', 'price_level'])

    for (const field of WITHHELD_CUSTOMER_FIELDS) {
      expect(select, field).not.toMatch(new RegExp(`\\b${field}\\b`))
    }
  })

  it('they go out as null even if the row somehow carried them; the shape of the rows does not change', async () => {
    const dataset = await loadCustomerMasterDataset(pool({
      ...ROW, email: 'a@b.com', phone: '555', whatsapp: '555', tax_id: 'XAXX010101000', primary_contact: 'Juan', price_level: 'L3',
    }))
    const [row] = dataset.normalizedRows

    expect(row).toMatchObject({ email: null, phone: null, whatsapp: null, taxId: null, primaryContact: null, priceLevel: null })
    expect(JSON.stringify(dataset)).not.toMatch(/a@b\.com|XAXX010101000|555|L3/)
    // What the screens do read stays.
    expect(row).toMatchObject({ customerId: 'C-1', name: 'Cliente Uno', assignedKam: 'Ana', salesRep: 'Beto' })
    expect(Object.keys(row)).toHaveLength(32)
  })

  it('the format version changed, so browsers holding the old shape download the new one', () => {
    expect(DATASET_RESPONSE_FORMAT_VERSION).toBe(4)
  })
})
