import { LOOKUP_SETS } from "@erp/shared";
import { prisma } from "./prisma.js";

export async function ensureLookups(companyId) {
  const lists = [];
  for (const def of LOOKUP_SETS) {
    let list = await prisma.lookupList.findUnique({
      where: { companyId_key: { companyId, key: def.key } },
      include: { options: { orderBy: { sortOrder: "asc" } } },
    });
    if (!list) {
      list = await prisma.lookupList.create({
        data: {
          companyId,
          key: def.key,
          label: def.label,
          options: {
            create: def.values.map((o, i) => ({
              value: o.value,
              label: o.label,
              sortOrder: i,
            })),
          },
        },
        include: { options: { orderBy: { sortOrder: "asc" } } },
      });
    } else if (!list.options.length && def.values.length) {
      await prisma.lookupOption.createMany({
        data: def.values.map((o, i) => ({
          listId: list.id,
          value: o.value,
          label: o.label,
          sortOrder: i,
        })),
      });
      list = await prisma.lookupList.findUnique({
        where: { id: list.id },
        include: { options: { orderBy: { sortOrder: "asc" } } },
      });
    }
    lists.push(list);
  }
  return lists;
}

export function listsToMap(lists) {
  const map = {};
  for (const list of lists) {
    map[list.key] = (list.options || [])
      .filter((o) => o.isActive)
      .map((o) => ({ value: o.value, label: o.label }));
  }
  return map;
}
