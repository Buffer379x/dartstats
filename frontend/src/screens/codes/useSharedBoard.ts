import { useQuery } from '@tanstack/react-query'
import { api } from '../../api/endpoints'

export const BOARD_KEY = ['shared-board']

/** The own board, if one is open. Only looks: nothing is shared before a button says so. */
export const useSharedBoard = (enabled = true) =>
  useQuery({ queryKey: BOARD_KEY, queryFn: async () => (await api.sharedBoard()) ?? null, staleTime: 0, gcTime: 0, enabled })
