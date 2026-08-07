/**
 * 应用骨架布局：左侧固定导航 + 内容区。
 * 页面通过 children 渲染在内容区，各页面自行用 SectionCard / Table 组织内容。
 */
import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import BusinessCenterIcon from '@mui/icons-material/BusinessCenter';
import DashboardIcon from '@mui/icons-material/Dashboard';
import DescriptionIcon from '@mui/icons-material/Description';
import StorageIcon from '@mui/icons-material/Storage';
import { NavLink } from 'react-router-dom';
import type { ReactNode } from 'react';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
}

/** 全站导航项（与 HashRouter 路由一一对应） */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: '仪表盘', icon: <DashboardIcon /> },
  { to: '/frameworks', label: '框架合同', icon: <DescriptionIcon /> },
  { to: '/businesses', label: '业务合同', icon: <BusinessCenterIcon /> },
  { to: '/renewals', label: '续签待办', icon: <AutorenewIcon /> },
  { to: '/relation', label: '关联查询', icon: <AccountTreeIcon /> },
  { to: '/data', label: '数据管理', icon: <StorageIcon /> },
];

const DRAWER_WIDTH = 220;

/** 应用骨架：左侧导航 + 右侧内容区 */
export function AppLayout({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <Drawer
        variant="permanent"
        sx={{
          width: DRAWER_WIDTH,
          flexShrink: 0,
          '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' },
        }}
      >
        <Toolbar>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            保险经纪合同管理系统
          </Typography>
        </Toolbar>
        <List>
          {NAV_ITEMS.map((item) => (
            <ListItemButton
              key={item.to}
              component={NavLink}
              to={item.to}
              end={item.to === '/'}
              sx={{ '&.active': { bgcolor: 'action.selected' } }}
            >
              <ListItemIcon>{item.icon}</ListItemIcon>
              <ListItemText primary={item.label} />
            </ListItemButton>
          ))}
        </List>
      </Drawer>
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: 3 }}>
        {children}
      </Box>
    </Box>
  );
}
