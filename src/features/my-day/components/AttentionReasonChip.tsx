// EX-001-HOTFIX3: the attention reason as a short colored chip ("Caída −42 %", "Inactiva",
// "Perdida"), the same style as the Estado chip. The full sentence is the tooltip and is read by
// screen readers. Used by the brand directory and by the Mi día brand table. Without a reason: "—".

import {
  EMPTY_VALUE,
} from '../format/myDayFormat'

import {
  attentionReasonChip,
} from '../format/myDayLabels'

type ChipBrand = Parameters<typeof attentionReasonChip>[0]

export function AttentionReasonChip({ brand }: { brand: ChipBrand }) {
  const chip = attentionReasonChip(brand)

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
