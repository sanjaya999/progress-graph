use futures_util::StreamExt;
use libwebrtc::{
    audio_source::native::NativeAudioSource, audio_stream::native::NativeAudioStream,
    peer_connection_factory::native::PeerConnectionFactoryExt, prelude::*,
    video_source::native::NativeVideoSource, video_stream::native::NativeVideoStream,
};
use tokio::{
    sync::mpsc,
    time::{Duration, sleep, timeout},
};

async fn pair(factories: [&PeerConnectionFactory; 2]) {
    let a = factories[0]
        .create_peer_connection(Default::default())
        .unwrap();
    let b = factories[1]
        .create_peer_connection(Default::default())
        .unwrap();
    let (tx, rx) = mpsc::unbounded_channel();
    let mut sources = Vec::new();
    let mut ice = Vec::new();
    for (index, pc) in [&a, &b].into_iter().enumerate() {
        let factory = factories[index];
        pc.on_connection_state_change(Some(Box::new(move |state| {
            eprintln!("Peer {index} connection {state:?}");
        })));
        let (send, candidates) = mpsc::unbounded_channel();
        ice.push(candidates);
        pc.on_ice_candidate(Some(Box::new(move |candidate| {
            let _ = send.send(candidate);
        })));
        sources.push(attach(factory, pc, index, &tx));
    }
    // The library defaults would change both local transceivers to send-only.
    let offer = a
        .create_offer(OfferOptions {
            offer_to_receive_audio: None,
            offer_to_receive_video: None,
            ..Default::default()
        })
        .await
        .unwrap();
    a.set_local_description(offer.clone()).await.unwrap();
    b.set_remote_description(offer).await.unwrap();
    let answer = b.create_answer(Default::default()).await.unwrap();
    b.set_local_description(answer.clone()).await.unwrap();
    a.set_remote_description(answer).await.unwrap();
    for (mut candidates, peer) in ice.into_iter().zip([b.clone(), a.clone()]) {
        tokio::spawn(async move {
            while let Some(candidate) = candidates.recv().await {
                peer.add_ice_candidate(candidate)
                    .await
                    .expect("local ICE candidate");
            }
        });
    }
    measure(sources, rx).await;
    a.close();
    b.close();
}

#[tokio::test(flavor = "multi_thread")]
async fn bidirectional_media() {
    let a = PeerConnectionFactory::default();
    let b = PeerConnectionFactory::default();
    let c = PeerConnectionFactory::default();
    timeout(Duration::from_secs(30), async {
        pair([&a, &b]).await;
        tokio::join!(pair([&a, &b]), pair([&b, &c]), pair([&c, &a]));
    })
    .await
    .expect("missing sound or changing video");
}

type Sources = (NativeAudioSource, NativeVideoSource);
type Remote = (usize, MediaStreamTrack);

fn attach(
    factory: &PeerConnectionFactory,
    pc: &PeerConnection,
    index: usize,
    tx: &mpsc::UnboundedSender<Remote>,
) -> Sources {
    let received = tx.clone();
    pc.on_track(Some(Box::new(move |e| {
        let _ = received.send((index, e.track));
    })));
    let audio = NativeAudioSource::new(Default::default(), 48000, 1, 0);
    let video = NativeVideoSource::new(
        VideoResolution {
            width: 320,
            height: 180,
        },
        false,
    );
    pc.add_track(
        MediaStreamTrack::Audio(factory.create_audio_track(&format!("mic-{index}"), audio.clone())),
        &[format!("media-{index}")],
    )
    .unwrap();
    pc.add_track(
        MediaStreamTrack::Video(
            factory.create_video_track(&format!("camera-{index}"), video.clone()),
        ),
        &[format!("media-{index}")],
    )
    .unwrap();

    (audio, video)
}

async fn measure(sources: Vec<Sources>, mut rx: mpsc::UnboundedReceiver<Remote>) {
    let mut readers = Vec::new();
    let count = sources.len();
    for _ in 0..count * 2 {
        let (index, track) = rx.recv().await.unwrap();
        readers.push(tokio::spawn(async move {
            match track {
                MediaStreamTrack::Audio(t) => {
                    eprintln!("Peer {index} received audio track");
                    let mut stream = NativeAudioStream::new(t, 48000, 1);
                    let mut audible = 0;
                    while audible < 10 {
                        let frame = stream.next().await.unwrap();
                        if frame.data.iter().any(|s| s.unsigned_abs() > 500) {
                            audible += 1
                        }
                    }
                    eprintln!("Peer {index} decoded audio");
                    (index, "audio")
                }
                MediaStreamTrack::Video(t) => {
                    eprintln!("Peer {index} received video track");
                    let mut stream = NativeVideoStream::new(t);
                    let mut range = (255, 0);
                    while range.1 - range.0 < 80 {
                        let frame = stream.next().await.unwrap();
                        let y = frame.buffer.to_i420().data().0[0] as i32;
                        range = (range.0.min(y), range.1.max(y));
                    }
                    eprintln!("Peer {index} decoded video");
                    (index, "video")
                }
            }
        }));
    }
    let writer = tokio::spawn(async move {
        for tick in 0..1500 {
            for (audio, video) in &sources {
                if tick % 4 == 0 {
                    let mut pixels = I420Buffer::new_black(320, 180);
                    pixels
                        .data_mut()
                        .0
                        .fill(if tick % 40 < 20 { 32 } else { 220 });
                    video.capture_frame(&VideoFrame::new(VideoRotation::VideoRotation0, pixels));
                }
                audio
                    .capture_frame(&AudioFrame {
                        sample_rate: 48000,
                        num_channels: 1,
                        samples_per_channel: 480,
                        data: (0..480)
                            .map(|n| {
                                ((n as f32 * std::f32::consts::TAU / 48.).sin() * 8000.) as i16
                            })
                            .collect::<Vec<_>>()
                            .into(),
                    })
                    .await
                    .unwrap();
            }
            sleep(Duration::from_millis(10)).await;
        }
    });
    let mut received = Vec::new();
    for reader in readers {
        received.push(reader.await.unwrap());
    }
    received.sort();
    let expected: Vec<_> = (0..count)
        .flat_map(|i| [(i, "audio"), (i, "video")])
        .collect();
    assert_eq!(received, expected);
    if std::env::var_os("BROWSER_PEERS").is_some() {
        while !std::path::Path::new("received").exists() {
            sleep(Duration::from_millis(50)).await;
        }
    }
    writer.abort();
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "started by browser.cjs with local SDP fixtures"]
async fn chromium() {
    timeout(Duration::from_secs(40), async {
        let count: usize = std::env::var("BROWSER_PEERS").unwrap().parse().unwrap();
        let mut peers = Vec::new();
        let mut sources = Vec::new();
        let (tx, rx) = mpsc::unbounded_channel();
        for index in 0..count {
            let factory = PeerConnectionFactory::default();
            let mut config = RtcConfiguration::default();
            config.continual_gathering_policy = ContinualGatheringPolicy::GatherOnce;
            let pc = factory.create_peer_connection(config).unwrap();
            sources.push(attach(&factory, &pc, index, &tx));
            let sdp = std::fs::read_to_string(format!("offer{index}")).unwrap();
            let Ok(offer) = SessionDescription::parse(&sdp, SdpType::Offer) else {
                panic!("browser offer rejected")
            };
            pc.set_remote_description(offer).await.unwrap();
            let answer = pc.create_answer(Default::default()).await.unwrap();
            pc.set_local_description(answer).await.unwrap();
            while pc.ice_gathering_state() != IceGatheringState::Complete {
                sleep(Duration::from_millis(20)).await;
            }
            let answer = pc.current_local_description().unwrap().to_string();
            std::fs::write("pending", answer).unwrap();
            std::fs::rename("pending", format!("answer{index}")).unwrap();
            peers.push((factory, pc));
        }
        if count == 2 {
            tokio::join!(measure(sources, rx), pair([&peers[0].0, &peers[1].0]));
        } else {
            measure(sources, rx).await;
        }
        for (_, pc) in peers {
            pc.close()
        }
    })
    .await
    .expect("Timed out receiving Chromium media");
}
