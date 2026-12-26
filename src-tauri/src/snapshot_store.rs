use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs::{self, File, OpenOptions},
    io::{BufReader, Write},
    path::Path,
};
use tauri::AppHandle;

const MAX_JS_REVISION: u64 = (1 << 53) - 1;

#[derive(Deserialize, Serialize)]
pub struct Checkpoint {
    version: u8,
    revision: u64,
    snapshot: Value,
}

pub(crate) fn read_checkpoint(directory: &Path) -> Result<Option<Checkpoint>, String> {
    let file = match File::open(directory.join("snapshot-v2.json")) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("로컬 기록을 열지 못했습니다: {e}")),
    };
    let data: Checkpoint = serde_json::from_reader(BufReader::new(file))
        .map_err(|e| format!("저장된 로컬 기록을 읽지 못했습니다: {e}"))?;
    if data.version != 2
        || !(1..=MAX_JS_REVISION).contains(&data.revision)
        || !data.snapshot.is_object()
    {
        return Err("저장된 로컬 기록의 형식을 확인해 주세요.".into());
    }
    Ok(Some(data))
}

pub(crate) fn save_checkpoint(
    directory: &Path,
    expected_revision: u64,
    snapshot: Value,
) -> Result<u64, String> {
    if !snapshot.is_object() {
        return Err("로컬 기록 형식이 올바르지 않습니다.".into());
    }
    fs::create_dir_all(directory).map_err(|e| e.to_string())?;
    // All windows and processes compare and replace under the same OS lock.
    let lock = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(directory.join("snapshot.lock"))
        .map_err(|e| e.to_string())?;
    // std::fs::File::lock returns Unsupported on Android.
    #[cfg(unix)]
    rustix::fs::flock(&lock, rustix::fs::FlockOperation::LockExclusive)
        .map_err(|e| e.to_string())?;
    #[cfg(windows)]
    lock.lock().map_err(|e| e.to_string())?;
    let current = read_checkpoint(directory)?;
    let revision = current.as_ref().map_or(0, |c| c.revision);
    let saved_revision = if current.as_ref().is_some_and(|c| c.snapshot == snapshot) {
        revision
    } else {
        if revision != expected_revision {
            return Err("다른 창에서 기록이 변경되었습니다. 최신 기록을 다시 열어 주세요.".into());
        }
        if revision >= MAX_JS_REVISION {
            return Err("로컬 기록의 버전 한도에 도달했습니다.".into());
        }
        let next = Checkpoint {
            version: 2,
            revision: revision + 1,
            snapshot,
        };
        replace_checkpoint(directory, &next)?;
        next.revision
    };
    // Sync the directory entry even on a retry after a previously failed sync.
    #[cfg(unix)]
    {
        let dir = File::open(directory).map_err(|e| e.to_string())?;
        rustix::fs::fsync(dir).map_err(|e| e.to_string())?;
    }
    Ok(saved_revision)
}

fn replace_checkpoint(directory: &Path, next: &Checkpoint) -> Result<(), String> {
    let mut temp = tempfile::NamedTempFile::new_in(directory).map_err(|e| e.to_string())?;
    {
        let mut writer = std::io::BufWriter::new(temp.as_file_mut());
        serde_json::to_writer(&mut writer, next).map_err(|e| e.to_string())?;
        writer.flush().map_err(|e| e.to_string())?;
    }
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist(directory.join("snapshot-v2.json"))
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn load_local_snapshot(app: AppHandle) -> Result<Option<Checkpoint>, String> {
    let directory = crate::profile_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || read_checkpoint(&directory))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_local_snapshot(
    app: AppHandle,
    expected_revision: u64,
    snapshot: Value,
) -> Result<u64, String> {
    let directory = crate::profile_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        save_checkpoint(&directory, expected_revision, snapshot)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn restores_after_close_and_rejects_a_stale_writer() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        let first = json!({"notes":[{"id":"old-install"}]});
        let next = json!({"notes":[{"id":"old-install"},{"id":"capture"}]});
        assert!(read_checkpoint(path).unwrap().is_none());
        assert_eq!(save_checkpoint(path, 0, first.clone()).unwrap(), 1);
        assert_eq!(save_checkpoint(path, 1, next.clone()).unwrap(), 2);
        assert_eq!(save_checkpoint(path, 1, next.clone()).unwrap(), 2);
        assert!(save_checkpoint(path, 1, first).is_err());
        assert_eq!(read_checkpoint(path).unwrap().unwrap().snapshot, next);
    }

    #[test]
    fn preserves_a_corrupt_checkpoint_for_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("snapshot-v2.json");
        fs::write(&file, b"partial").unwrap();
        assert!(save_checkpoint(dir.path(), 0, json!({"notes":[]})).is_err());
        assert_eq!(fs::read(file).unwrap(), b"partial");
    }

    #[test]
    fn concurrent_writers_cannot_replace_each_others_first_save() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        let gate = std::sync::Barrier::new(2);
        let attempts = std::thread::scope(|scope| {
            let write = |id: &str| {
                let data = json!({"notes": [{"id": id}]});
                gate.wait();
                save_checkpoint(path, 0, data.clone()).map(|revision| (revision, data))
            };
            let a = scope.spawn(move || write("first"));
            let b = write("second");
            [a.join().unwrap(), b]
        });
        let successes: Vec<_> = attempts.into_iter().flatten().collect();
        assert_eq!(successes.len(), 1);
        assert_eq!(successes[0].0, 1);
        assert_eq!(
            read_checkpoint(path).unwrap().unwrap().snapshot,
            successes[0].1
        );
    }
}
