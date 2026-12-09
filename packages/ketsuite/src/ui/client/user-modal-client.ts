/** Browser-only extension boundary for deployments with an external identity provider. */
export { createRecordModal, createRecordPage } from './record-runtime.tsx'
export type { RecordDefinition, RecordContext, RecordContextEnvelope } from './record-runtime.tsx'
export {
  userModalDefinition,
  userPageActions,
  userPageDefinition,
} from '../../modules/user_backend/modal/user-modal-view.tsx'
export type { UserModalData } from '../../modules/user_backend/modal/user-modal-view.tsx'
