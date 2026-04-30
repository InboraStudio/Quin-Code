
use napi_derive::napi;
use sysinfo::{CpuRefreshKind, RefreshKind, System, MemoryRefreshKind};
use std::sync::Mutex;

lazy_static::lazy_static! {
    static ref SYSTEM: Mutex<System> = Mutex::new(System::new_with_specifics(
        RefreshKind::new()
            .with_cpu(CpuRefreshKind::everything())
            .with_memory(MemoryRefreshKind::everything())
    ));
}

#[napi(object)]
pub struct SystemStats {
    pub cpu_usage: f64,
    pub total_memory: i64,
    pub used_memory: i64,
    pub free_memory: i64,
}

#[napi]
pub fn get_system_stats() -> SystemStats {
    let mut sys = SYSTEM.lock().unwrap();
    
    // Refresh specific stats
    sys.refresh_cpu();
    sys.refresh_memory();

    let cpu_usage = sys.global_cpu_info().cpu_usage() as f64;
    let total_memory = sys.total_memory() as i64;
    let used_memory = sys.used_memory() as i64;
    let free_memory = sys.free_memory() as i64;

    SystemStats {
        cpu_usage,
        total_memory,
        used_memory,
        free_memory,
    }
}
