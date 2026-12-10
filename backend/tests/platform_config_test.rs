use backend::services::trust_engine::platform_config::get_all_platform_domains;

#[test]
fn returns_the_real_known_platforms_with_correct_domains() {
    let domains = get_all_platform_domains();
    let expected: [(&str, &str); 10] = [
        ("b2brazil", "b2brazil.com"),
        ("alibaba", "alibaba.com"),
        ("tradewheel", "tradewheel.com"),
        ("exporthub", "exporthub.com"),
        ("b2bmap", "b2bmap.com"),
        ("thomasnet", "thomasnet.com"),
        ("kompass", "kompass.com"),
        ("wholesalecentral", "wholesalecentral.com"),
        ("madeinchina", "made-in-china.com"),
        ("globalsources", "globalsources.com"),
    ];
    for (platform, domain) in expected {
        assert_eq!(
            domains.get(platform),
            Some(&domain.to_string()),
            "expected '{}' to map to '{}'",
            platform,
            domain
        );
    }
}

#[test]
fn returns_exactly_the_platforms_currently_configured_no_more_no_less() {
    let domains = get_all_platform_domains();
    assert_eq!(
        domains.len(),
        10,
        "expected exactly the platforms currently in platform_domains.json - \
         update this test if a new platform is genuinely added"
    );
}

#[test]
fn does_not_contain_a_genuinely_unconfigured_platform() {
    let domains = get_all_platform_domains();
    assert_eq!(domains.get("sap_ariba"), None);
    assert_eq!(domains.get("olx"), None, "OLX is no longer supported");
    assert_eq!(domains.get("some_random_platform"), None);
}

#[test]
fn repeated_calls_return_consistent_data() {
    let first_call = get_all_platform_domains();
    let second_call = get_all_platform_domains();
    assert_eq!(first_call, second_call);
}

#[test]
fn returns_a_genuine_clone_not_a_shared_mutable_reference() {
    let mut first_call = get_all_platform_domains();
    first_call.insert("fake_platform".to_string(), "fake.com".to_string());

    let second_call = get_all_platform_domains();
    assert_eq!(
        second_call.get("fake_platform"),
        None,
        "expected the static, real data to remain genuinely unaffected by mutating a returned clone"
    );
    assert_eq!(second_call.len(), 10);
}

#[test]
fn domain_values_contain_no_protocol_or_trailing_slash() {
    // A real, honest sanity check - these values get compared
    // directly against extracted hostnames elsewhere, so a stray
    // "https://" or trailing "/" would silently break every match.
    let domains = get_all_platform_domains();
    for (platform, domain) in domains.iter() {
        assert!(
            !domain.starts_with("http"),
            "expected {}'s domain to be a bare hostname, not a full URL: {}",
            platform,
            domain
        );
        assert!(
            !domain.ends_with('/'),
            "expected {}'s domain to have no trailing slash: {}",
            platform,
            domain
        );
    }
}
