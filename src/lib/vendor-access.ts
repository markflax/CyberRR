import type { VendorAccessFields } from "@/server/authz/authorize";
import type { VendorDetail } from "@/server/domains/vendor/service";

/** Map a loaded vendor detail row to the access fields used by authorize helpers. */
export function vendorAccessFields(vendor: VendorDetail): VendorAccessFields {
  return {
    organizationId: vendor.organizationId,
    classification: vendor.classification,
    businessOwnerId: vendor.businessOwnerId,
    relationshipManagerId: vendor.relationshipManagerId,
    procurementOwnerId: vendor.procurementOwnerId,
    securityOwnerId: vendor.securityOwnerId,
    legalOwnerId: vendor.legalOwnerId,
    createdById: vendor.createdById,
    businessUnits: vendor.businessUnits.map((bu) => ({
      businessUnitId: bu.businessUnitId,
      businessUnit: {
        businessUnitId: bu.businessUnitId,
        legalEntityId: bu.businessUnit.legalEntityId,
        regionId: bu.businessUnit.regionId,
      },
    })),
  };
}