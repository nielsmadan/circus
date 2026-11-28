pub const MAX_SECRET_BYTES: usize = 8 * 1024;

#[derive(Clone, PartialEq, Eq)]
pub struct Secret(Vec<u8>);

impl Secret {
    #[cfg(test)]
    pub(crate) fn new(bytes: Vec<u8>) -> Self {
        Self(bytes)
    }

    pub fn expose(&self) -> &[u8] {
        &self.0
    }
}

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret(redacted)")
    }
}

fn zero(bytes: &mut [u8]) {
    for byte in bytes.iter_mut() {
        // volatile so the optimiser cannot drop a write to memory that is about to be freed
        unsafe { std::ptr::write_volatile(byte, 0) };
    }
    std::sync::atomic::compiler_fence(std::sync::atomic::Ordering::SeqCst);
}

impl Drop for Secret {
    fn drop(&mut self) {
        zero(&mut self.0);
    }
}

const NOT_STRING_FIELDS: &str = "expected an object of string fields";

pub fn over_cap_message() -> String {
    format!("the key fields are over {MAX_SECRET_BYTES} bytes")
}

fn json_len(text: &str) -> usize {
    let escaped: usize = text
        .chars()
        .map(|c| match c {
            '"' | '\\' | '\u{08}' | '\u{0c}' | '\n' | '\r' | '\t' => 2,
            c if u32::from(c) < 0x20 => 6,
            c => c.len_utf8(),
        })
        .sum();
    escaped + 2
}

struct SecretFields<'a> {
    over_cap: &'a std::cell::Cell<bool>,
}

impl<'de> serde::de::Visitor<'de> for SecretFields<'_> {
    type Value = Secret;

    fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("an object of string fields")
    }

    fn visit_str<E: serde::de::Error>(self, _value: &str) -> Result<Secret, E> {
        Err(E::custom(NOT_STRING_FIELDS))
    }

    fn visit_string<E: serde::de::Error>(self, value: String) -> Result<Secret, E> {
        zero(&mut value.into_bytes());
        Err(E::custom(NOT_STRING_FIELDS))
    }

    fn visit_map<A: serde::de::MapAccess<'de>>(self, mut map: A) -> Result<Secret, A::Error> {
        let mut encoded = Secret(Vec::with_capacity(MAX_SECRET_BYTES));
        encoded.0.push(b'{');
        while let Some((name, value)) = map.next_entry::<String, String>()? {
            let separator = usize::from(encoded.0.len() > 1);
            let entry = separator + json_len(&name) + 1 + json_len(&value);
            if encoded.0.len() + entry + 1 > MAX_SECRET_BYTES {
                zero(&mut value.into_bytes());
                self.over_cap.set(true);
                return Err(serde::de::Error::custom(over_cap_message()));
            }
            if separator == 1 {
                encoded.0.push(b',');
            }
            let written = serde_json::to_writer(&mut encoded.0, &name)
                .and_then(|()| {
                    encoded.0.push(b':');
                    serde_json::to_writer(&mut encoded.0, &value)
                })
                .map_err(serde::de::Error::custom);
            zero(&mut value.into_bytes());
            written?;
        }
        encoded.0.push(b'}');
        Ok(encoded)
    }
}

impl<'de> serde::Deserialize<'de> for Secret {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let over_cap = std::cell::Cell::new(false);
        deserializer
            .deserialize_any(SecretFields {
                over_cap: &over_cap,
            })
            .map_err(|_| {
                serde::de::Error::custom(if over_cap.get() {
                    over_cap_message()
                } else {
                    NOT_STRING_FIELDS.to_string()
                })
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fields_of(len: usize) -> String {
        let overhead = r#"{"api_key":""}"#.len();
        format!(r#"{{"api_key":"{}"}}"#, "k".repeat(len - overhead))
    }

    #[test]
    fn secrets_deserialize_from_an_object_of_strings_into_json_bytes() {
        let secret: Secret =
            serde_json::from_str(r#"{"api_key":"sk-1","management_key":"m\"x"}"#).expect("object");
        assert_eq!(
            secret.expose(),
            br#"{"api_key":"sk-1","management_key":"m\"x"}"#
        );
        let empty: Secret = serde_json::from_str("{}").expect("empty object");
        assert_eq!(empty.expose(), b"{}");
        for invalid in [r#"{"api_key":1}"#, r#""sk-1""#, r#"["sk-1"]"#, "null"] {
            assert!(
                serde_json::from_str::<Secret>(invalid).is_err(),
                "{invalid}"
            );
        }
    }

    #[test]
    fn a_secret_given_as_a_string_is_refused_without_echoing_it() {
        let texts = [
            r#""sk-canary""#,
            r#"{"api_key":12345}"#,
            r#"{"api_key":true}"#,
            r#"{"api_key":{"nested":"sk-canary"}}"#,
        ];
        let values = [
            serde_json::json!("sk-canary"),
            serde_json::json!({"api_key": 12345}),
            serde_json::json!({"api_key": true}),
            serde_json::json!({"api_key": {"nested": "sk-canary"}}),
        ];
        let errors = texts
            .iter()
            .map(|text| {
                serde_json::from_str::<Secret>(text)
                    .expect_err(text)
                    .to_string()
            })
            .chain(values.into_iter().map(|value| {
                serde_json::from_value::<Secret>(value)
                    .expect_err("value")
                    .to_string()
            }));
        for error in errors {
            assert!(
                error.contains("expected an object of string fields"),
                "{error}"
            );
            for echoed in ["canary", "12345", "true", "nested"] {
                assert!(!error.contains(echoed), "{error}");
            }
        }
    }

    #[test]
    fn encoded_fields_of_exactly_the_cap_are_accepted() {
        let text = fields_of(MAX_SECRET_BYTES);
        let secret: Secret = serde_json::from_str(&text).expect("at the cap");
        assert_eq!(secret.expose(), text.as_bytes());
    }

    #[test]
    fn encoded_fields_one_byte_over_the_cap_are_refused() {
        let error = serde_json::from_str::<Secret>(&fields_of(MAX_SECRET_BYTES + 1))
            .expect_err("over the cap");
        assert_eq!(error.to_string(), over_cap_message());
    }

    #[test]
    fn the_cap_counts_the_escapes_in_the_encoded_fields() {
        let quotes = "\"".repeat(MAX_SECRET_BYTES / 2);
        let text = serde_json::json!({ "api_key": quotes }).to_string();
        assert!(text.len() > MAX_SECRET_BYTES);
        let error = serde_json::from_str::<Secret>(&text).expect_err("escapes count");
        assert_eq!(error.to_string(), over_cap_message());
    }

    #[test]
    fn json_len_matches_the_serialised_length_of_each_escape_class() {
        for text in [
            "plain",
            "é€😀",
            "\"",
            "\\",
            "\n\r\t",
            "\u{08}\u{0c}",
            "\u{01}\u{1f}\u{7f}",
            "",
        ] {
            assert_eq!(
                json_len(text),
                serde_json::to_string(text).expect("string").len(),
                "{text:?}"
            );
        }
    }

    #[test]
    fn escape_heavy_fields_at_the_cap_never_grow_the_buffer() {
        let control = "\u{01}".repeat((MAX_SECRET_BYTES - "{\"k\":\"\"}".len()) / 6);
        let text = serde_json::json!({ "k": control }).to_string();
        assert!(text.len() <= MAX_SECRET_BYTES);
        let secret: Secret = serde_json::from_str(&text).expect("within the cap");
        assert_eq!(secret.expose(), text.as_bytes());
        assert_eq!(secret.0.capacity(), MAX_SECRET_BYTES);
    }

    #[test]
    fn the_debug_form_is_redacted() {
        let shown = format!("{:?}", Secret::new(b"sk-or-canary-7f3a".to_vec()));
        assert_eq!(shown, "Secret(redacted)");
    }
}
