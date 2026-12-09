// IC-001A: the ONE rule of "purchase order open". The server (JS) and the browser (TS) keep a copy of the same two lists and this test
// fails if they differ; it also fails if some other file brings back its own list of purchase order statuses.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  PURCHASE_ORDER_APPROVAL_STATUSES as BROWSER_APPROVAL,
  PURCHASE_ORDER_RECEIVABLE_STATUSES as BROWSER_RECEIVABLE,
  isApprovalPendingPurchaseOrderStatus as browserApproval,
  isReceivablePurchaseOrderStatus as browserReceivable,
  normalizePurchaseOrderStatus as browserNormalize,
} from '../../src/core/business/analytics/purchasing/purchaseOrderStatus'
import {
  PURCHASE_ORDER_APPROVAL_STATUSES as SERVER_APPROVAL,
  PURCHASE_ORDER_RECEIVABLE_STATUSES as SERVER_RECEIVABLE,
  isApprovalPendingPurchaseOrderStatus as serverApproval,
  isReceivablePurchaseOrderStatus as serverReceivable,
  normalizePurchaseOrderStatus as serverNormalize,
  normalizedPurchaseOrderStatusSql,
} from '../../server/services/purchaseOrderStatusRules.js'
import { MY_DAY_AVAILABILITY_RULES } from '../../server/services/myDayAvailabilityRules.js'

const ROOT = process.cwd()

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry)

    if (entry === 'node_modules' || entry === 'dist') {
      return []
    }

    if (statSync(path).isDirectory()) {
      return sourceFiles(path)
    }

    return /\.(ts|tsx|js)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry) ? [path] : []
  })
}

describe('IC-001A one rule of purchase order status (server and browser)', () => {
  it('the two copies of the lists are identical', () => {
    expect([...BROWSER_RECEIVABLE]).toEqual([...SERVER_RECEIVABLE])
    expect([...BROWSER_APPROVAL]).toEqual([...SERVER_APPROVAL])
    expect([...SERVER_RECEIVABLE]).toEqual(['PENDING RECEIPT', 'PARTIALLY RECEIVED', 'PENDING BILLING/PARTIALLY RECEIVED'])
    expect([...SERVER_APPROVAL]).toEqual(['PENDING SUPERVISOR APPROVAL'])
  })

  it('both sides answer the same for every status of production and for odd spellings', () => {
    const statuses = [
      'Pending Receipt', 'Partially Received', 'Pending Billing/Partially Received', 'Pending Supervisor Approval',
      'Pending Bill', 'Fully Billed', 'Closed', 'Cancelled', '  pending   receipt ', 'PENDING RECEIPT', '', null, undefined,
    ]

    for (const status of statuses) {
      expect(browserNormalize(status), String(status)).toBe(serverNormalize(status))
      expect(browserReceivable(status), String(status)).toBe(serverReceivable(status))
      expect(browserApproval(status), String(status)).toBe(serverApproval(status))
    }
  })

  it('"por recibir" and "por aprobar" are apart, and Pending Bill, Fully Billed or no status never count', () => {
    for (const status of ['Pending Receipt', 'Partially Received', 'Pending Billing/Partially Received']) {
      expect(browserReceivable(status), status).toBe(true)
      expect(browserApproval(status), status).toBe(false)
    }

    expect(browserApproval('Pending Supervisor Approval')).toBe(true)
    expect(browserReceivable('Pending Supervisor Approval')).toBe(false)

    for (const status of ['Pending Bill', 'Fully Billed', 'Closed', 'Cancelled', '', null, undefined]) {
      expect(browserReceivable(status), String(status)).toBe(false)
      expect(browserApproval(status), String(status)).toBe(false)
    }
  })

  it('"Mi día" reads its statuses from the one rule (no list of its own)', () => {
    expect([...MY_DAY_AVAILABILITY_RULES.purchaseOrders.receivableStatuses]).toEqual([...SERVER_RECEIVABLE])
    expect([...MY_DAY_AVAILABILITY_RULES.purchaseOrders.approvalStatuses]).toEqual([...SERVER_APPROVAL])
  })

  it('the SQL compares the status normalized like the code does', () => {
    expect(normalizedPurchaseOrderStatusSql('status')).toBe(
      "UPPER(REGEXP_REPLACE(BTRIM(COALESCE(status, '')), '\\s+', ' ', 'g'))",
    )
  })

  it('no other file keeps a list of purchase order statuses (the old blacklist, Pending Bill, Fully Billed)', () => {
    const owners = new Set([
      join('server', 'services', 'purchaseOrderStatusRules.js'),
      join('src', 'core', 'business', 'analytics', 'purchasing', 'purchaseOrderStatus.ts'),
    ])
    const offenders: string[] = []

    for (const file of [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'server'))]) {
      const name = relative(ROOT, file)

      if (owners.has(name) || name.includes(`${join('server', 'migrations')}`)) {
        continue
      }

      const text = readFileSync(file, 'utf8')

      if (/isClosedPurchaseOrderStatus|CLOSED_PURCHASE_ORDER_STATUS_TOKENS|pendingStatuses|arrivedStatuses|['"]Pending Bill['"]|['"]Fully Billed['"]/.test(text)) {
        offenders.push(name)
      }
    }

    expect(offenders).toEqual([])
  })
})
