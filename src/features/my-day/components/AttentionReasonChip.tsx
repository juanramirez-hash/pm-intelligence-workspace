// EX-001-HOTFIX3: the attention reason as a short colored chip ("Caída −42 %", "Inactiva",
// "Perdida"), the same style as the Estado chip. The full sentence is the tooltip and is read by
// screen readers. Used by the brand directory, the Mi día brand table and (CU-001B) the Clientes
// directory, which passes the chip already built (customerAttentionChip). Without a reason: "—".

import {
  EMPTY_VALUE,
} from '../format/myDayFormat'

import {
  attentionReasonChip,
  type AttentionReasonChip as AttentionChip,
} from '../format/myDayLabels'

type ChipBrand = Parameters<typeof attentionReasonChip>[0]

export function AttentionReasonChip({ brand, chip: ready }: { brand?: ChipBrand, chip?: AttentionChip | null }) {
  const chip = ready ?? (brand ? attentionReasonChip(brand) : null)

  if (!chip) {
    return <>{EMPTY_VALUE}</>
  }

  return (
    <span
      data-attention-reason="true"
      data-attention-kind={chip.kind}
      title={chip.phrase}
      className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${chip.className}`}
    >
      <span aria-hidden="true">{chip.label}</span>
      <span className="sr-only">{chip.phrase}</span>
    </span>
  )
}
