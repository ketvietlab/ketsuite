import { RecordScreenFrame } from './page-frame.tsx'
import { Surface } from 'faifo-design'
import { hospitalityCatalogueCreateBack, hospitalityScopedHref } from './scoped-href.ts'
import {
  type BranchChoice,
  type Frame,
  type PolicyRow,
  propertyFeedback,
  propertyForm,
  type PropertyFormValues,
  type PropertyAddressOptions,
  stack,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const newPropertyScreen = (
  _: Translator,
  values: PropertyFormValues,
  policies: readonly PolicyRow[],
  branches: readonly BranchChoice[],
  locale: string,
  frame: Frame,
  currentUrl: URL,
  errors: readonly string[] = [],
  addressOptions?: PropertyAddressOptions,
): TemplateResult => {
  const context = new URL(currentUrl)
  context.searchParams.set('lang', locale)
  const back = hospitalityCatalogueCreateBack(context, '/admin/hospitality/properties')
  return (
    <RecordScreenFrame
      translator={_}
      title={_('hospitality_core.property.create.title')}
      frame={frame}
      body={stack([
        <Surface
          title={_('hospitality_core.property.section.information')}
          description={_('hospitality_core.property.create.hint')}
          body={stack([
            propertyFeedback(_, null, errors),
            propertyForm(
              _,
              values,
              policies,
              branches,
              locale,
              hospitalityScopedHref(
                currentUrl,
                `/admin/hospitality/properties/new?lang=${encodeURIComponent(locale)}&returnTo=${encodeURIComponent(back)}`,
              ),
              _('hospitality_core.property.action.create'),
              back,
              true,
              addressOptions,
            ),
          ])}
        />,
      ])}
    />
  )
}
