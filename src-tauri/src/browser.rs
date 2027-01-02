use std::time::Duration;

use crate::error::{CircusError, ErrorKind};
use crate::process::{ProcessRunner, ProcessSpec};
use crate::rl;

pub const OPEN_URL_TIMEOUT: Duration = Duration::from_secs(15);
pub const OPEN_URL_HOSTS: &[&str] = &[
    "app.factory.ai",
    "opencode.ai",
    "openrouter.ai",
    "vercel.com",
];
const OPEN: &str = "/usr/bin/open";
const URL_MAX_CHARS: usize = 2_048;
const NOT_OPENED: &str = "The browser could not be opened.";

pub fn allowed_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    url.len() <= URL_MAX_CHARS
        && url.bytes().all(|b| b.is_ascii_graphic())
        && OPEN_URL_HOSTS.contains(&host)
}

pub fn open_url_spec(url: &str) -> Result<ProcessSpec, CircusError> {
    if !allowed_url(url) {
        return Err(CircusError::invalid(format!("Circus doesn't open {url:?}")));
    }
    Ok(ProcessSpec {
        program: OPEN.to_string(),
        args: vec![url.to_string()],
        timeout: OPEN_URL_TIMEOUT,
        ..ProcessSpec::default()
    })
}

pub fn open_url<R: ProcessRunner>(runner: &R, url: &str, dry_run: bool) -> Result<(), CircusError> {
    let spec = open_url_spec(url)?;
    if dry_run {
        return Ok(());
    }
    match runner.run(&spec) {
        Ok(output) if output.exit_code == Some(0) => Ok(()),
        Ok(output) => Err(CircusError {
            kind: ErrorKind::Launch,
            message: NOT_OPENED.to_string(),
            exit_code: output.exit_code,
            stderr_tail: rl::non_empty_tail(output.stderr.trim_end()),
        }),
        Err(error) => Err(CircusError {
            kind: ErrorKind::Launch,
            ..rl::map_run_error(error, NOT_OPENED)
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::{OnDeadline, ProcessOutput, RunError};
    use std::sync::Mutex;

    struct FakeRunner {
        specs: Mutex<Vec<ProcessSpec>>,
        result: Result<ProcessOutput, RunError>,
    }

    impl FakeRunner {
        fn returning(result: Result<ProcessOutput, RunError>) -> Self {
            Self {
                specs: Mutex::new(Vec::new()),
                result,
            }
        }

        fn exiting(code: i32, stderr: &str) -> Self {
            Self::returning(Ok(ProcessOutput {
                exit_code: Some(code),
                stdout: Vec::new(),
                stderr: stderr.to_string(),
            }))
        }

        fn recorded(&self) -> Vec<ProcessSpec> {
            self.specs.lock().expect("specs").clone()
        }
    }

    impl ProcessRunner for FakeRunner {
        fn run(&self, spec: &ProcessSpec) -> Result<ProcessOutput, RunError> {
            self.specs.lock().expect("specs").push(spec.clone());
            self.result.clone()
        }
    }

    #[test]
    fn open_url_opens_a_provider_console_with_open() {
        let runner = FakeRunner::exiting(0, "");
        let urls = [
            "https://openrouter.ai/settings/keys",
            "https://app.factory.ai/settings/api-keys",
            "https://opencode.ai/auth",
            "https://opencode.ai?x=1",
            "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys",
        ];
        for url in urls {
            assert_eq!(open_url(&runner, url, false), Ok(()), "{url}");
        }
        let specs = runner.recorded();
        assert_eq!(specs.len(), urls.len());
        assert_eq!(specs[0].program, "/usr/bin/open");
        assert_eq!(
            specs[0].args,
            vec!["https://openrouter.ai/settings/keys".to_string()]
        );
        assert_eq!(specs[0].on_deadline, OnDeadline::Terminate);
        assert_eq!(specs[0].timeout, OPEN_URL_TIMEOUT);
    }

    #[test]
    fn open_url_refuses_other_hosts_and_schemes_without_spawning() {
        let runner = FakeRunner::exiting(0, "");
        for url in [
            "http://openrouter.ai/settings/keys",
            "https://example.com/",
            "https://openrouter.ai.example.com/",
            "https://evil.openrouter.ai/",
            "https://user@openrouter.ai/",
            "https://openrouter.ai:8443/",
            "http://vercel.com/d",
            "https://vercel.com.example.com/",
            "https://evil.vercel.com/",
            "https://user@vercel.com/",
            "https://vercel.com:8443/",
            "https://openrouter.ai/a b",
            "https://openrouter.ai/\n",
            "file:///etc/passwd",
            "-a Safari",
            "",
        ] {
            let error = open_url(&runner, url, false).expect_err(url);
            assert_eq!(error.kind, ErrorKind::InvalidArgument, "{url:?}");
        }
        assert!(runner.recorded().is_empty());
    }

    #[test]
    fn open_url_in_a_dry_run_opens_nothing() {
        let runner = FakeRunner::exiting(0, "");
        assert_eq!(
            open_url(&runner, "https://openrouter.ai/settings/keys", true),
            Ok(())
        );
        assert!(runner.recorded().is_empty());
    }

    #[test]
    fn a_failed_open_is_a_launch_error() {
        let failed = FakeRunner::exiting(1, "LSOpenURLsWithRole() failed\n");
        let error = open_url(&failed, "https://opencode.ai/auth", false).expect_err("fails");
        assert_eq!(error.kind, ErrorKind::Launch);
        assert_eq!(
            error.stderr_tail.as_deref(),
            Some("LSOpenURLsWithRole() failed")
        );
        let missing = FakeRunner::returning(Err(RunError::NotFound));
        let error = open_url(&missing, "https://opencode.ai/auth", false).expect_err("missing");
        assert_eq!(error.kind, ErrorKind::Launch);
    }
}
