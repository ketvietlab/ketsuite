import type { JSXChild } from '@ketvietlab/ketjs-view'

// Choices richer than a radio group's plain labels: a row of filter pills and, below it, cards that each carry
// a figure, a name and a line of detail. Every choice is a native radio inside its label, so the form posts the
// one ticked and the keyboard moves between them as in any radio group; the pill or card is its visible control
// (`client/choice-cards.css`). A K48 delivery's carrier choice is the first user.

/** Initials standing for a party the kit ships no brand mark of, such as a carrier. */
export const Monogram = ({ text }: { text: string }) => (
  <span data-ui="monogram" aria-hidden="true">
    {text}
  </span>
)

export type ChoiceChip = {
  value: string
  label: string
  /** A short figure after the label, such as a count or a starting price. */
  meta?: string
  /** Initials before the label; none for the "all" pill. */
  monogram?: string
  checked: boolean
}

/** One line of radio pills choosing what a panel below shows, scrolling sideways when they do not fit. */
export const ChoiceChips = (props: {
  name: string
  label: string
  chips: readonly ChoiceChip[]
  disabled?: boolean
}) => (
  <div data-ui="choice-chips" role="radiogroup" aria-label={props.label}>
    {props.chips.map((chip) => (
      <label data-ui="choice-chip" data-monogram={chip.monogram ? true : null}>
        <input
          type="radio"
          name={props.name}
          value={chip.value}
          checked={chip.checked}
          disabled={props.disabled ?? false}
          autocomplete="off"
        />
        {chip.monogram ? <Monogram text={chip.monogram} /> : null}
        <span data-ui="choice-chip-label">{chip.label}</span>
        {chip.meta ? <span data-ui="choice-chip-meta">{chip.meta}</span> : null}
      </label>
    ))}
  </div>
)

export type ChoiceCard = {
  value: string
  /** The figure the card leads with, such as a price. */
  figure: string
  label: string
  meta?: string
  /** Whose choice it is, with its initials, when the cards shown come from more than one party. */
  party?: { name: string; monogram: string }
  checked: boolean
  /** Filtered out: it stays in the form, so a choice ticked before the filter changed is still posted. */
  hidden?: boolean
}

/** A captioned inset panel of radio cards, three to a row on a wide screen, scrolling within when many. */
export const ChoiceCards = (props: {
  name: string
  label: string
  caption: JSXChild
  cards: readonly ChoiceCard[]
  required?: boolean
  disabled?: boolean
}) => (
  <div data-ui="choice-panel">
    <div data-ui="choice-caption">{props.caption}</div>
    <div data-ui="choice-cards" role="radiogroup" aria-label={props.label}>
      {props.cards.map((card) => (
        <label data-ui="choice-card" data-party={card.party ? true : null} hidden={card.hidden ? true : null}>
          <input
            type="radio"
            name={props.name}
            value={card.value}
            checked={card.checked}
            required={props.required ?? false}
            disabled={props.disabled ?? false}
            autocomplete="off"
          />
          {card.party ? (
            <span data-ui="choice-card-party">
              <Monogram text={card.party.monogram} />
              <span>{card.party.name}</span>
            </span>
          ) : null}
          <span data-ui="choice-card-figure">{card.figure}</span>
          <span data-ui="choice-card-label">{card.label}</span>
          <span data-ui="choice-card-meta">{card.meta ?? ''}</span>
        </label>
      ))}
    </div>
  </div>
)

/** Chips over cards, as one choice reads: the pills filter the cards below them. */
export const ChoicePicker = ({ children }: { children: JSXChild }) => (
  <div data-ui="choice-picker">{children}</div>
)

/**
 * The group of a delivery's where/when facts or a dialog's parcel fields that runs four to a row (`client/four-across.css`).
 * Its form grids take `columns={4}` and its description lists `columns="auto"`, so each fact lines up under a field
 * above it where the width allows; narrower, the design system's own layouts apply.
 */
export const FourAcross = ({ children }: { children: JSXChild }) => (
  <div data-ui="four-across">{children}</div>
)
