import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import TajCodPaymentProviderService from "./service"

export default ModuleProvider(Modules.PAYMENT, {
  services: [TajCodPaymentProviderService],
})
