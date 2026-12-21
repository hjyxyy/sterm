import type { StermApi } from './index'

declare global {
  interface Window {
    sterm: StermApi
  }
}
