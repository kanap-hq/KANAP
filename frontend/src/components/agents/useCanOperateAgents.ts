import { useAuth } from '../../auth/AuthContext';

/** Whether the person may act on an agent's work, as the server asks (`assertAgentOperate`): a reader sees no such button. */
export function useCanOperateAgents(): boolean {
  const { hasLevel } = useAuth();
  return hasLevel('ai_agents', 'contributor') || hasLevel('ai_settings', 'admin');
}
