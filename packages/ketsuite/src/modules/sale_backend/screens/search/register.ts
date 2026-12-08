import type { SaleGroup } from '../../group.ts'
import { searchFilterFunctions } from './functions.ts'

/** The search bar's functions every sales list applies and saves its searches through. */
export const searchGroup: SaleGroup = { functions: searchFilterFunctions }
