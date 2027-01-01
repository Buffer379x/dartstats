import { useQuery } from '@tanstack/react-query'
import { api } from '../api/endpoints'
import { useMe } from './session'

export const equipmentKey = (user: number) => ['equipment', user]

/** The own darts with their figures. Matches played since may have changed those. */
export function useEquipment(enabled = true) {
  const me = useMe()
  return useQuery({
    queryKey: equipmentKey(me.id),
    queryFn: ({ signal }) => api.equipment(signal),
    enabled,
    staleTime: 0,
  })
}
