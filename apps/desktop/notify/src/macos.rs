use crate::{App, Job};
use block2::{DynBlock, RcBlock};
use objc2::{
    AnyThread, define_class, msg_send,
    rc::Retained,
    runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject},
    sel,
};
use objc2_foundation::{NSArray, NSBundle, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotification, UNNotificationPresentationOptions,
    UNNotificationRequest, UNNotificationResponse, UNNotificationSound, UNUserNotificationCenter,
    UNUserNotificationCenterDelegate,
};
use std::sync::OnceLock;

static CLICKED: OnceLock<fn(&str)> = OnceLock::new();

define_class!(
    // SAFETY: NSObject has no rules for subclasses, and the class has no state.
    #[unsafe(super(NSObject))]
    struct Clicks;

    unsafe impl NSObjectProtocol for Clicks {}

    unsafe impl UNUserNotificationCenterDelegate for Clicks {
        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn clicked(&self, _center: &UNUserNotificationCenter, response: &UNNotificationResponse, done: &DynBlock<dyn Fn()>) {
            if let Some(clicked) = CLICKED.get() {
                clicked(&response.notification().request().identifier().to_string());
            }
            done.call(());
        }
        /// Without this, nothing shows while the app is in front.
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn present(
            &self,
            _center: &UNUserNotificationCenter,
            _notification: &UNNotification,
            done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            use UNNotificationPresentationOptions as Show;
            done.call((Show::Banner | Show::List | Show::Sound,));
        }
    }
);

pub struct System {
    center: Retained<UNUserNotificationCenter>,
    /// The center doesn't keep it alive.
    _clicks: Retained<Clicks>,
}
impl System {
    pub fn open(_app: &App, clicked: fn(&str)) -> Result<Self, ()> {
        // Outside an app bundle, asking for the center ends the process.
        NSBundle::mainBundle().bundleIdentifier().ok_or(())?;
        let _ = CLICKED.set(clicked);
        let clicks = Clicks::alloc().set_ivars(());
        // SAFETY: `init` of NSObject.
        let clicks: Retained<Clicks> = unsafe { msg_send![super(clicks), init] };
        let center = UNUserNotificationCenter::currentNotificationCenter();
        center.setDelegate(Some(ProtocolObject::from_ref(&*clicks)));
        Ok(Self { center, _clicks: clicks })
    }
    pub fn run(&mut self, job: &Job) -> Result<(), ()> {
        match job {
            Job::Ask => {
                use UNAuthorizationOptions as May;
                self.center.requestAuthorizationWithOptions_completionHandler(
                    May::Alert | May::Sound | May::Badge,
                    &RcBlock::new(|_: Bool, _: *mut NSError| {}),
                );
            }
            Job::Show(note) => {
                let content = UNMutableNotificationContent::new();
                content.setTitle(&NSString::from_str(&note.title));
                content.setBody(&NSString::from_str(&note.body));
                content.setThreadIdentifier(&NSString::from_str(&note.tag));
                if !note.silent {
                    content.setSound(Some(&UNNotificationSound::defaultSound()));
                }
                let request =
                    UNNotificationRequest::requestWithIdentifier_content_trigger(&NSString::from_str(&note.tag), &content, None);
                self.center.addNotificationRequest_withCompletionHandler(&request, None);
            }
            Job::Clear(tag) => {
                let tags = NSArray::from_retained_slice(&[NSString::from_str(tag)]);
                self.center.removeDeliveredNotificationsWithIdentifiers(&tags);
            }
            Job::ClearAll => self.center.removeAllDeliveredNotifications(),
            Job::Count(unread) => {
                // From macOS 13.
                if self.center.respondsToSelector(sel!(setBadgeCount:withCompletionHandler:)) {
                    self.center.setBadgeCount_withCompletionHandler(*unread as _, None);
                }
            }
        }
        Ok(())
    }
}
