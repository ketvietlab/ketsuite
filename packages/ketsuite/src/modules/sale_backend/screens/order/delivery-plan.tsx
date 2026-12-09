// The delivery plan form: where the order's delivery plan is still open, it is set beside its
// terms (P51).

import { Button, Surface } from 'faifo-design'
import { RecordFieldForm } from '../../../../ui/client/record-form.tsx'
import { deliveryFields } from './fields.tsx'
import { canPlan, t } from './shared.tsx'
import type { Context } from './shared.tsx'

export const deliveryPlanCard = (c: Context) =>
  !c.data.permissions.saveDeliveryPromise || !canPlan(c) ? null : (
    <Surface
      title={t(c, 'delivery.plan')}
      body={
        <RecordFieldForm
          kind={c.kind}
          command="saveDeliveryPromise"
          fields={deliveryFields(c)}
          actions={[<Button type="submit" label={t(c, 'action.saveDeliveryPromise')} disabled={c.busy} />]}
        />
      }
    />
  )
