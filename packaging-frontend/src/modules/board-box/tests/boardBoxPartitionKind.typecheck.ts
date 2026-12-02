import type { BoardBoxPartition } from '../domain/types'

type BoardBoxPartitionKind = BoardBoxPartition['kind']

const supportedKind: BoardBoxPartitionKind = 'vertical-A'
void supportedKind

// V2 does not expose legacy physical-record kinds.
// @ts-expect-error legacy V1 partition kinds are not part of the V2 contract
const legacyKind: BoardBoxPartitionKind = 'divider'
void legacyKind
