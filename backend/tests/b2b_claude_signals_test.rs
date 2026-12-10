use backend::services::{
    features::signals::build_b2b_claude_signals,
    trust_engine::claude::{
        B2bClaudeAnalysis, Finding, IMAGE_ANALYSIS_ENABLED, ImageAssessment, PriceAssessment,
    },
};

fn make_analysis(
    legitimacy_found: bool,
    consistency_found: bool,
    specificity_found: bool,
    contact_found: bool,
) -> B2bClaudeAnalysis {
    B2bClaudeAnalysis {
        business_legitimacy: Finding {
            found: legitimacy_found,
            evidence: "legitimacy evidence".to_string(),
        },
        registration_consistency: Finding {
            found: consistency_found,
            evidence: "consistency evidence".to_string(),
        },
        listing_specificity: Finding {
            found: specificity_found,
            evidence: "specificity evidence".to_string(),
        },
        pricing_transparency: PriceAssessment {
            verdict: "normal".to_string(),
            reasoning: "pricing reasoning".to_string(),
        },
        contact_verifiability: Finding {
            found: contact_found,
            evidence: "contact evidence".to_string(),
        },
        urgency_language: Finding {
            found: false,
            evidence: "no urgency detected".to_string(),
        },
        advance_payment_request: Finding {
            found: false,
            evidence: "no advance payment detected".to_string(),
        },
        untraceable_payment_method: Finding {
            found: false,
            evidence: "no untraceable payment method".to_string(),
        },
        regulated_product: Finding::default(),
        maker_claim_mismatch: Finding::default(),
        off_platform_request: Finding::default(),
        image_authenticity: ImageAssessment {
            verdict: "not verified".to_string(),
            reasoning: "no images provided".to_string(),
        },
        overall_risk_notes: "overall notes".to_string(),
    }
}

#[test]
fn produces_exactly_nine_signals() {
    // "Deal off the platform" is shown on every scan (Dec 10).
    let analysis = make_analysis(true, true, true, true);
    let signals = build_b2b_claude_signals(&analysis);
    assert_eq!(signals.len(), 9);
}

#[test]
fn found_false_maps_to_caution_for_b2b_finding_signals() {
    let analysis = make_analysis(false, false, false, false);
    let signals = build_b2b_claude_signals(&analysis);

    for label in [
        "Overall legitimacy check",
        "Registration consistency",
        "Listing detail",
        "Contact info",
    ] {
        let signal = signals.iter().find(|s| s.label == label).unwrap();
        assert_eq!(
            signal.signal_type, "caution",
            "expected 'caution' for {}",
            label
        );
        // Listing detail reads "Vague" for a templated listing; the other
        // three keep "Not confirmed".
        let expected = if label == "Listing detail" {
            "Vague"
        } else {
            "Not confirmed"
        };
        assert_eq!(signal.value, expected, "wrong value for {}", label);
    }
}

#[test]
fn found_true_maps_to_good_for_b2b_finding_signals() {
    let analysis = make_analysis(true, true, true, true);
    let signals = build_b2b_claude_signals(&analysis);

    for label in [
        "Overall legitimacy check",
        "Registration consistency",
        "Listing detail",
        "Contact info",
    ] {
        let signal = signals.iter().find(|s| s.label == label).unwrap();
        assert_eq!(signal.signal_type, "good", "expected 'good' for {}", label);
        // Listing detail reads "Specific" for a detailed listing; the
        // other three keep "Confirmed".
        let expected = if label == "Listing detail" {
            "Specific"
        } else {
            "Confirmed"
        };
        assert_eq!(signal.value, expected, "wrong value for {}", label);
    }
}

#[test]
fn mixed_results_are_each_scored_independently() {
    let analysis = make_analysis(true, false, true, false);
    let signals = build_b2b_claude_signals(&analysis);

    let legitimacy = signals
        .iter()
        .find(|s| s.label == "Overall legitimacy check")
        .unwrap();
    let consistency = signals
        .iter()
        .find(|s| s.label == "Registration consistency")
        .unwrap();
    let specificity = signals
        .iter()
        .find(|s| s.label == "Listing detail")
        .unwrap();
    let contact = signals.iter().find(|s| s.label == "Contact info").unwrap();

    assert_eq!(legitimacy.signal_type, "good");
    assert_eq!(consistency.signal_type, "caution");
    assert_eq!(specificity.signal_type, "good");
    assert_eq!(contact.signal_type, "caution");
}

#[test]
fn b2b_never_shows_a_duplicate_listing_card() {
    // On B2B, Claude only judges whether the description is specific or
    // vague - it never looks for copies - so the card is "Listing detail".
    for found in [true, false] {
        let signals = build_b2b_claude_signals(&make_analysis(true, true, found, true));
        assert!(signals.iter().all(|s| s.label != "Duplicate listing"));
        assert!(signals.iter().any(|s| s.label == "Listing detail"));
    }
}

#[test]
fn each_signal_carries_the_real_evidence_text() {
    let analysis = make_analysis(true, true, true, true);
    let signals = build_b2b_claude_signals(&analysis);

    let legitimacy = signals
        .iter()
        .find(|s| s.label == "Overall legitimacy check")
        .unwrap();
    assert_eq!(legitimacy.sub, "legitimacy evidence");
}

#[test]
fn each_signal_has_the_correct_real_category_and_check_type() {
    let analysis = make_analysis(true, true, true, true);
    let signals = build_b2b_claude_signals(&analysis);

    let legitimacy = signals
        .iter()
        .find(|s| s.label == "Overall legitimacy check")
        .unwrap();
    assert_eq!(legitimacy.category, "company");
    assert_eq!(legitimacy.check_type, "existence");

    let consistency = signals
        .iter()
        .find(|s| s.label == "Registration consistency")
        .unwrap();
    assert_eq!(consistency.category, "company");
    assert_eq!(consistency.check_type, "consistency");

    let specificity = signals
        .iter()
        .find(|s| s.label == "Listing detail")
        .unwrap();
    assert_eq!(specificity.category, "listing");
    assert_eq!(specificity.check_type, "pattern");

    let contact = signals.iter().find(|s| s.label == "Contact info").unwrap();
    assert_eq!(contact.category, "identity");
    assert_eq!(contact.check_type, "existence");
}

#[test]
fn price_analysis_signal_uses_pricing_transparency_verdict_directly() {
    let analysis = make_analysis(true, true, true, true);
    let signals = build_b2b_claude_signals(&analysis);
    let price = signals
        .iter()
        .find(|s| s.label == "Price analysis")
        .unwrap();
    assert_eq!(price.value, "normal");
    assert_eq!(price.signal_type, "good");
    assert_eq!(price.sub, "pricing reasoning");
}

#[test]
fn urgency_and_advance_payment_use_the_opposite_polarity_from_the_other_four() {
    let mut analysis = make_analysis(true, true, true, true);
    analysis.urgency_language.found = true;
    analysis.advance_payment_request.found = true;
    let signals = build_b2b_claude_signals(&analysis);

    let urgency = signals
        .iter()
        .find(|s| s.label == "Urgency language")
        .unwrap();
    assert_eq!(
        urgency.signal_type, "caution",
        "found=true must mean CAUTION here, not good"
    );
    assert_eq!(urgency.value, "Detected");

    let advance_payment = signals
        .iter()
        .find(|s| s.label == "Advance payment request")
        .unwrap();
    assert_eq!(advance_payment.signal_type, "caution");
    assert_eq!(
        advance_payment.value, "Full prepayment",
        "full payment before shipment by a normal method"
    );
}

#[test]
fn untraceable_payment_method_is_named_separately() {
    let mut analysis = make_analysis(true, true, true, true);
    analysis.untraceable_payment_method.found = true;
    analysis.untraceable_payment_method.evidence = "Accepts Western Union.".to_string();
    let signals = build_b2b_claude_signals(&analysis);
    let payment = signals
        .iter()
        .find(|s| s.label == "Advance payment request")
        .unwrap();
    assert_eq!(payment.value, "Untraceable payment");
    assert_eq!(payment.signal_type, "caution");
    assert_eq!(payment.sub, "Accepts Western Union.");
}

#[test]
fn urgency_and_advance_payment_show_good_when_not_found() {
    let analysis = make_analysis(true, true, true, true);
    let signals = build_b2b_claude_signals(&analysis);
    let urgency = signals
        .iter()
        .find(|s| s.label == "Urgency language")
        .unwrap();
    assert_eq!(urgency.signal_type, "good");
    assert_eq!(urgency.value, "None found");
}

#[test]
fn a_push_off_the_platform_turns_its_card_yellow() {
    let mut analysis = make_analysis(true, true, true, true);
    let clean = build_b2b_claude_signals(&analysis);
    let before = clean.len();
    let card = clean
        .iter()
        .find(|s| s.label == "Deal off the platform")
        .unwrap();
    assert_eq!(card.value, "None found");
    assert_eq!(card.signal_type, "good");
    analysis.off_platform_request.found = true;
    analysis.off_platform_request.evidence =
        "\"Contact me on WhatsApp for best price\"".to_string();
    let signals = build_b2b_claude_signals(&analysis);
    // The same card changes; no card is added.
    assert_eq!(signals.len(), before);
    let card = signals
        .iter()
        .find(|s| s.label == "Deal off the platform")
        .unwrap();
    assert_eq!(card.value, "Asks to leave the platform");
    assert_eq!(card.signal_type, "caution");
    assert_eq!(card.sub, "\"Contact me on WhatsApp for best price\"");
}

#[test]
fn image_authenticity_is_not_checked_while_images_are_off() {
    if IMAGE_ANALYSIS_ENABLED {
        return; // only applies while image checking is switched off
    }
    let analysis = make_analysis(true, true, true, true);
    let signals = build_b2b_claude_signals(&analysis);
    let image = signals
        .iter()
        .find(|s| s.label == "Image authenticity")
        .unwrap();
    assert_eq!(image.value, "Not checked");
    assert_eq!(image.signal_type, "info");
}

#[test]
fn image_authenticity_signal_maps_not_verified_to_info() {
    if !IMAGE_ANALYSIS_ENABLED {
        return; // only applies when image checking is switched on
    }
    let analysis = make_analysis(true, true, true, true);
    let signals = build_b2b_claude_signals(&analysis);
    let image = signals
        .iter()
        .find(|s| s.label == "Image authenticity")
        .unwrap();
    assert_eq!(image.value, "not verified");
    assert_eq!(image.signal_type, "info");
}

#[test]
fn image_authenticity_signal_maps_original_to_good() {
    if !IMAGE_ANALYSIS_ENABLED {
        return;
    }
    let mut analysis = make_analysis(true, true, true, true);
    analysis.image_authenticity.verdict = "original".to_string();
    let signals = build_b2b_claude_signals(&analysis);
    let image = signals
        .iter()
        .find(|s| s.label == "Image authenticity")
        .unwrap();
    assert_eq!(image.signal_type, "good");
}
