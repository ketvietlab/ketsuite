import type { SaleGroup } from '../../group.ts'
import { periodWords } from './words.ts'

/** The words the overview and the analysis share; the group declares nothing else. */
export const periodGroup: SaleGroup = { messages: periodWords }
