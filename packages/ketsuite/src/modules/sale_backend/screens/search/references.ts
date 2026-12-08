// Who sold an order, in which team, to whom (D19). The screen names the choices; a team
// filter "not set" is an order outside every team.
export const SALES_REFERENCES = [
  { key: 'userId', label: 'sale_backend.field.salesperson', type: 'reference' },
  { key: 'teamId', label: 'sale_backend.field.team', type: 'reference' },
  { key: 'partnerId', label: 'sale_backend.field.customer', type: 'reference' },
] as const
