export type Role = 'treasurer' | 'guard'

export type DeliveryStatus = 'open' | 'ok' | 'short' | 'needs_review' | 'accepted' | 'disputed'

export type ReadingPhase = 'before' | 'after'

export interface VendorReply {
  action: 'accept' | 'dispute'
  note: string
  at: string
}

export interface Delivery {
  id: string
  vendorId: string
  vendorName: string
  billedL: number
  beforeCm: number
  afterCm: number
  receivedL: number
  shortL: number
  shortPct: number
  status: DeliveryStatus
  beforeAt: string | null
  afterAt: string | null
  beforePhotoUrl: string | null
  afterPhotoUrl: string | null
  vendorReply: VendorReply | null
}

/** Extra context the receipt screen needs on top of the Delivery contract. */
export interface DeliveryDetail extends Delivery {
  pumpOff: boolean
  tankLengthM: number
  tankWidthM: number
  societyName: string
  billedAt: string
}

export interface Society {
  name: string
  tankLengthM: number
  tankWidthM: number
  tankDepthCm: number | null
}

export interface Vendor {
  id: string
  name: string
  phone: string | null
}

export interface Me {
  id: string
  name: string
  email: string
  role: Role
  society: Society | null
  vendors: Vendor[]
}

export interface SetupInput {
  societyName: string
  tankLengthM: number
  tankWidthM: number
  tankDepthCm?: number | null
  vendors: { id?: string; name: string; phone?: string | null }[]
  guard?: { name: string; email: string; password: string }
}

export interface VendorInput {
  name: string
  phone?: string | null
}

export interface UpdateDeliveryInput {
  billedL?: number
  status?: 'ok' | 'short' | 'needs_review'
}

export interface UploadTicket {
  url: string
  key: string
}

export interface CreateDeliveryInput {
  vendorId: string
  billedL: number
}

export interface ReadingInput {
  phase: ReadingPhase
  levelCm: number
  photoKey: string
  capturedAt: string
  /** Sent with the BEFORE reading: the guard confirmed the pump was off. */
  pumpOff?: boolean
}

export interface SharedReceipt {
  token: string
  delivery: DeliveryDetail
  canRespond: boolean
}

export interface ErrorBody {
  error: string
}
